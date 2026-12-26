import { canonicalizeBookmarkUrl, extractDomainLabel, normalizeOrigin } from './url';
import { estimatePasswordStrength } from './password';
import type { Bookmark, CustomField, LoginItem, PasswordHistoryEntry, TotpConfig } from './types';

export interface DuplicateLoginGroup {
  id: string;
  key: string;
  matchType: 'exact' | 'same-origin-user' | 'same-origin';
  label: string;
  items: LoginItem[];
  recommendedStrategy: LoginMergeStrategy;
}

export type LoginMergeStrategy = 'auto' | 'keep-newest' | 'keep-stronger' | 'manual';

export interface LoginMergeFieldOverrides {
  title?: string;
  url?: string;
  username?: string;
  password?: string;
  notes?: string;
  folderId?: string | null;
  tags?: string[];
  favorite?: boolean;
  totp?: TotpConfig | null;
  customFields?: CustomField[];
}

export interface LoginMergeResult {
  merged: LoginItem;
  trashedIds: string[];
  archivedPasswordCount: number;
  mergedTagsCount: number;
  conflicts: Array<keyof LoginMergeFieldOverrides>;
}

export interface DuplicateBookmarkGroup {
  id: string;
  canonicalUrl: string;
  items: Bookmark[];
}

export interface BookmarkMergeResult {
  merged: Bookmark;
  trashedIds: string[];
}

function normalizeUser(username: string): string {
  return username.trim().toLowerCase();
}

function compareNewest(a: { updatedAt: string }, b: { updatedAt: string }): number {
  return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
}

/**
 * Finds groups of active (non-trashed) logins that are candidates for merging:
 * 1. Same normalized origin + same normalized username (exact / same-origin-user)
 * 2. Optional: same origin with blank/similar usernames
 */
export function findDuplicateLoginGroups(
  logins: LoginItem[],
  options?: { includeSameOriginDifferentUser?: boolean },
): DuplicateLoginGroup[] {
  const active = logins.filter((l) => !l.deletedAt);
  const byOriginUser = new Map<string, LoginItem[]>();

  for (const item of active) {
    const origin = normalizeOrigin(item.url || item.origin);
    if (!origin) continue;
    const key = `${origin}::${normalizeUser(item.username)}`;
    const list = byOriginUser.get(key) ?? [];
    list.push(item);
    byOriginUser.set(key, list);
  }

  const groups: DuplicateLoginGroup[] = [];
  const groupedIds = new Set<string>();

  for (const [key, items] of byOriginUser.entries()) {
    if (items.length < 2) continue;
    items.sort(compareNewest);
    const passwords = new Set(items.map((i) => i.password));
    const matchType = passwords.size === 1 ? 'exact' : 'same-origin-user';
    const first = items[0]!;
    groups.push({
      id: `dup-${key}`,
      key,
      matchType,
      label: `${extractDomainLabel(first.url || first.origin)} (${first.username || 'no username'})`,
      items,
      recommendedStrategy: matchType === 'exact' ? 'auto' : 'keep-newest',
    });
    for (const i of items) groupedIds.add(i.id);
  }

  if (options?.includeSameOriginDifferentUser) {
    const byOrigin = new Map<string, LoginItem[]>();
    for (const item of active) {
      if (groupedIds.has(item.id)) continue;
      const origin = normalizeOrigin(item.url || item.origin);
      if (!origin) continue;
      const list = byOrigin.get(origin) ?? [];
      list.push(item);
      byOrigin.set(origin, list);
    }
    for (const [origin, items] of byOrigin.entries()) {
      if (items.length < 2) continue;
      items.sort(compareNewest);
      groups.push({
        id: `dup-origin-${origin}`,
        key: origin,
        matchType: 'same-origin',
        label: extractDomainLabel(origin),
        items,
        recommendedStrategy: 'manual',
      });
    }
  }

  return groups;
}

export function detectLoginMergeConflicts(items: LoginItem[]): Array<keyof LoginMergeFieldOverrides> {
  if (items.length < 2) return [];
  const conflicts: Array<keyof LoginMergeFieldOverrides> = [];
  const unique = <T,>(arr: T[]) => new Set(arr).size > 1;

  if (unique(items.map((i) => i.title.trim()))) conflicts.push('title');
  if (unique(items.map((i) => i.username.trim()))) conflicts.push('username');
  if (unique(items.map((i) => i.password))) conflicts.push('password');
  if (unique(items.map((i) => i.url.trim()))) conflicts.push('url');
  if (unique(items.map((i) => i.notes.trim()).filter(Boolean))) conflicts.push('notes');
  if (unique(items.map((i) => i.folderId).filter(Boolean))) conflicts.push('folderId');
  if (unique(items.map((i) => i.totp?.secret ?? '').filter(Boolean))) conflicts.push('totp');

  return conflicts;
}

/**
 * Merges 2+ LoginItems safely into one primary record:
 * - Never loses overwritten passwords: archives them inside encrypted `passwordHistory`.
 * - Unions tags, deduplicates customFields by label+value, preserves `favorite` if any is true.
 * - Joins distinct notes cleanly with separator.
 * - Returns IDs of superseded items so caller moves them to recoverable Trash.
 */
export function mergeLogins(
  items: LoginItem[],
  options?: {
    strategy?: LoginMergeStrategy;
    primaryId?: string;
    overrides?: LoginMergeFieldOverrides;
    now?: string;
  },
): LoginMergeResult {
  if (items.length < 2) {
    throw new Error('At least two login items are required to merge');
  }

  const now = options?.now ?? new Date().toISOString();
  const strategy = options?.strategy ?? 'auto';
  const sortedNewest = [...items].sort(compareNewest);

  const primary =
    (options?.primaryId ? items.find((i) => i.id === options.primaryId) : undefined) ??
    sortedNewest[0]!;
  const others = items.filter((i) => i.id !== primary.id);
  const conflicts = detectLoginMergeConflicts(items);

  // Determine winning password based on strategy
  let chosenPassword = primary.password;
  if (options?.overrides?.password !== undefined) {
    chosenPassword = options.overrides.password;
  } else if (strategy === 'keep-stronger') {
    const strongest = [...items].sort(
      (a, b) =>
        estimatePasswordStrength(b.password).entropyBits -
        estimatePasswordStrength(a.password).entropyBits,
    )[0]!;
    chosenPassword = strongest.password;
  } else if (strategy === 'keep-newest' || strategy === 'auto') {
    chosenPassword = sortedNewest[0]!.password;
  }

  // Archive every distinct non-winning password + existing password history
  const seenPasswords = new Set<string>([chosenPassword]);
  const history: PasswordHistoryEntry[] = [];

  for (const item of sortedNewest) {
    if (item.password && !seenPasswords.has(item.password)) {
      seenPasswords.add(item.password);
      history.push({
        password: item.password,
        changedAt: item.passwordChangedAt || item.updatedAt,
        source: 'merge',
      });
    }
    for (const h of item.passwordHistory ?? []) {
      if (h.password && !seenPasswords.has(h.password)) {
        seenPasswords.add(h.password);
        history.push(h);
      }
    }
  }
  const boundedHistory = history
    .sort((a, b) => Date.parse(b.changedAt) - Date.parse(a.changedAt))
    .slice(0, 20);

  // Merge tags (case-insensitive dedupe, preserve first casing)
  const tagMap = new Map<string, string>();
  for (const item of items) {
    for (const tag of item.tags) {
      const k = tag.trim().toLowerCase();
      if (k && !tagMap.has(k)) tagMap.set(k, tag.trim());
    }
  }

  // Merge distinct notes
  const noteParts: string[] = [];
  const seenNotes = new Set<string>();
  for (const item of sortedNewest) {
    const trimmed = item.notes.trim();
    if (trimmed && !seenNotes.has(trimmed)) {
      seenNotes.add(trimmed);
      noteParts.push(trimmed);
    }
  }

  // Merge custom fields by normalized label+value
  const fieldMap = new Map<string, CustomField>();
  for (const item of sortedNewest) {
    for (const f of item.customFields ?? []) {
      const key = `${f.label.trim().toLowerCase()}::${f.value}`;
      if (!fieldMap.has(key)) fieldMap.set(key, f);
    }
  }

  const chosenUrl = options?.overrides?.url ?? primary.url;
  const chosenTitle = options?.overrides?.title ?? primary.title;
  const chosenUsername = options?.overrides?.username ?? primary.username;
  const chosenNotes = options?.overrides?.notes ?? noteParts.join('\n\n---\n\n');
  const chosenFolderId =
    options?.overrides?.folderId !== undefined
      ? options.overrides.folderId
      : (primary.folderId ?? others.find((o) => o.folderId !== null)?.folderId ?? null);
  const chosenTags = options?.overrides?.tags ?? [...tagMap.values()];
  const chosenFavorite = options?.overrides?.favorite ?? items.some((i) => i.favorite);
  const chosenTotp =
    options?.overrides?.totp !== undefined
      ? options.overrides.totp
      : (primary.totp ?? others.find((o) => o.totp !== null)?.totp ?? null);
  const chosenCustomFields = options?.overrides?.customFields ?? [...fieldMap.values()];

  const earliestCreated = items.reduce(
    (min, i) => (Date.parse(i.createdAt) < Date.parse(min) ? i.createdAt : min),
    primary.createdAt,
  );
  const latestUsed = items.reduce<string | null>((max, i) => {
    if (!i.lastUsedAt) return max;
    if (!max) return i.lastUsedAt;
    return Date.parse(i.lastUsedAt) > Date.parse(max) ? i.lastUsedAt : max;
  }, primary.lastUsedAt);

  const passwordChanged = chosenPassword !== primary.password;

  const merged: LoginItem = {
    ...primary,
    title: chosenTitle,
    url: chosenUrl,
    origin: normalizeOrigin(chosenUrl) || primary.origin,
    username: chosenUsername,
    password: chosenPassword,
    notes: chosenNotes,
    folderId: chosenFolderId,
    tags: chosenTags,
    favorite: chosenFavorite,
    totp: chosenTotp,
    customFields: chosenCustomFields,
    passwordHistory: boundedHistory,
    createdAt: earliestCreated,
    updatedAt: now,
    passwordChangedAt: passwordChanged ? now : primary.passwordChangedAt,
    lastUsedAt: latestUsed,
    version: Math.max(...items.map((i) => i.version)) + 1,
    deletedAt: null,
  };

  return {
    merged,
    trashedIds: others.map((o) => o.id),
    archivedPasswordCount: boundedHistory.length,
    mergedTagsCount: chosenTags.length,
    conflicts,
  };
}

/**
 * Finds groups of duplicate bookmarks by canonical URL (ignoring tracking params & trailing slash).
 */
export function findDuplicateBookmarkGroups(bookmarks: Bookmark[]): DuplicateBookmarkGroup[] {
  const active = bookmarks.filter((b) => !b.deletedAt);
  const byUrl = new Map<string, Bookmark[]>();

  for (const b of active) {
    const canon = b.canonicalUrl || canonicalizeBookmarkUrl(b.url);
    const list = byUrl.get(canon) ?? [];
    list.push(b);
    byUrl.set(canon, list);
  }

  const groups: DuplicateBookmarkGroup[] = [];
  for (const [canonicalUrl, items] of byUrl.entries()) {
    if (items.length < 2) continue;
    items.sort(compareNewest);
    groups.push({ id: `bm-dup-${canonicalUrl}`, canonicalUrl, items });
  }
  return groups;
}

export function mergeBookmarks(
  items: Bookmark[],
  options?: { primaryId?: string; now?: string },
): BookmarkMergeResult {
  if (items.length < 2) {
    throw new Error('At least two bookmarks are required to merge');
  }
  const now = options?.now ?? new Date().toISOString();
  const sortedNewest = [...items].sort(compareNewest);
  const primary =
    (options?.primaryId ? items.find((i) => i.id === options.primaryId) : undefined) ??
    sortedNewest[0]!;
  const others = items.filter((i) => i.id !== primary.id);

  const tagMap = new Map<string, string>();
  for (const item of items) {
    for (const tag of item.tags) {
      const k = tag.trim().toLowerCase();
      if (k && !tagMap.has(k)) tagMap.set(k, tag.trim());
    }
  }

  const descriptions: string[] = [];
  const seenDesc = new Set<string>();
  for (const item of sortedNewest) {
    const d = item.description.trim();
    if (d && !seenDesc.has(d)) {
      seenDesc.add(d);
      descriptions.push(d);
    }
  }

  const merged: Bookmark = {
    ...primary,
    canonicalUrl: primary.canonicalUrl || canonicalizeBookmarkUrl(primary.url),
    description: descriptions.join('\n\n'),
    tags: [...tagMap.values()],
    folderId: primary.folderId ?? others.find((o) => o.folderId !== null)?.folderId ?? null,
    favorite: items.some((i) => i.favorite),
    readingList: items.some((i) => Boolean(i.readingList)),
    updatedAt: now,
    version: Math.max(...items.map((i) => i.version)) + 1,
    deletedAt: null,
  };

  return {
    merged,
    trashedIds: others.map((o) => o.id),
  };
}
