import { describe, expect, it } from 'vitest';
import {
  analyzeVaultHealth,
  buildPairingUri,
  canonicalizeBookmarkUrl,
  estimatePasswordStrength,
  findDuplicateBookmarkGroups,
  findDuplicateLoginGroups,
  generatePassphrase,
  generatePassword,
  isSafeForAutofill,
  mergeBookmarks,
  mergeLogins,
  originsMatch,
  parseAndValidatePairingUri,
  resolveItemConflict,
  wouldCreateFolderCycle,
  type Bookmark,
  type LoginItem,
} from './index';

function makeLogin(overrides: Partial<LoginItem> & { id: string }): LoginItem {
  const now = '2026-12-01T10:00:00.000Z';
  return {
    type: 'login',
    title: 'Example',
    url: 'https://example.com/login',
    origin: 'https://example.com',
    username: 'alice@example.com',
    password: 'StrongPassword!99',
    notes: '',
    folderId: null,
    tags: [],
    favorite: false,
    createdAt: now,
    updatedAt: now,
    passwordChangedAt: now,
    lastUsedAt: null,
    customFields: [],
    passwordHistory: [],
    totp: null,
    version: 1,
    archived: false,
    deletedAt: null,
    ...overrides,
  };
}

function makeBookmark(overrides: Partial<Bookmark> & { id: string }): Bookmark {
  const now = '2026-12-01T10:00:00.000Z';
  return {
    type: 'bookmark',
    title: 'Docs',
    url: 'https://example.com/docs',
    canonicalUrl: 'https://example.com/docs',
    description: '',
    folderId: null,
    tags: [],
    favorite: false,
    order: 0,
    createdAt: now,
    updatedAt: now,
    version: 1,
    archived: false,
    deletedAt: null,
    ...overrides,
  };
}

describe('url and origin matching', () => {
  it('matches exact origin and safe http->https upgrade only', () => {
    expect(originsMatch('https://github.com/login', 'https://github.com/settings')).toBe(true);
    expect(originsMatch('http://github.com/login', 'https://github.com/login')).toBe(true);
    expect(originsMatch('https://github.com/login', 'http://github.com/login')).toBe(false);
    expect(originsMatch('https://example.com', 'https://evil-example.com')).toBe(false);
    expect(originsMatch('https://example.com', 'https://app.example.com')).toBe(false);
    expect(
      originsMatch('https://example.com', 'https://app.example.com', { allowSubdomains: true }),
    ).toBe(true);
  });

  it('blocks dangerous schemes for autofill', () => {
    expect(isSafeForAutofill('javascript:alert(1)')).toBe(false);
    expect(isSafeForAutofill('data:text/html,hi')).toBe(false);
    expect(isSafeForAutofill('chrome://settings')).toBe(false);
    expect(isSafeForAutofill('http://example.com')).toBe(false);
    expect(isSafeForAutofill('http://example.com', { allowHttp: true })).toBe(true);
    expect(isSafeForAutofill('https://example.com')).toBe(true);
  });

  it('canonicalizes bookmark URLs by stripping tracking params', () => {
    expect(canonicalizeBookmarkUrl('https://Example.com/docs/?utm_source=x&a=1&fbclid=y')).toBe(
      'https://example.com/docs?a=1',
    );
  });
});

describe('password generator and strength', () => {
  it('generates passwords meeting requested length and sets', () => {
    const pw = generatePassword({
      length: 24,
      uppercase: true,
      lowercase: true,
      digits: true,
      symbols: true,
      excludeAmbiguous: true,
    });
    expect(pw.length).toBe(24);
    expect(/[A-Z]/.test(pw)).toBe(true);
    expect(/[a-z]/.test(pw)).toBe(true);
    expect(/[0-9]/.test(pw)).toBe(true);
    expect(/[0O1lI|]/.test(pw)).toBe(false);
  });

  it('generates multi-word passphrase', () => {
    const phrase = generatePassphrase({
      words: 5,
      separator: '-',
      capitalize: true,
      includeNumber: true,
    });
    expect(phrase.split('-').length).toBe(5);
    expect(/\d{2}/.test(phrase)).toBe(true);
  });

  it('rates common passwords as very weak and long random as strong', () => {
    expect(estimatePasswordStrength('password123').score).toBe(0);
    expect(estimatePasswordStrength('xK9#mP2!qL7@vN4$zR8').score).toBeGreaterThanOrEqual(3);
  });
});

describe('password and bookmark merge engine', () => {
  it('detects duplicate logins and merges preserving password history & tags', () => {
    const older = makeLogin({
      id: '11111111-1111-1111-1111-111111111111',
      password: 'OldWeakPassword1!',
      notes: 'Legacy note',
      tags: ['Work', 'Legacy'],
      favorite: true,
      updatedAt: '2026-10-01T10:00:00.000Z',
      passwordChangedAt: '2026-10-01T10:00:00.000Z',
    });
    const newer = makeLogin({
      id: '22222222-2222-2222-2222-222222222222',
      password: 'NewUltraStrong!Password#2026',
      notes: 'Current note',
      tags: ['work', 'Primary'],
      favorite: false,
      updatedAt: '2026-12-01T10:00:00.000Z',
      passwordChangedAt: '2026-12-01T10:00:00.000Z',
    });

    const groups = findDuplicateLoginGroups([older, newer]);
    expect(groups.length).toBe(1);
    expect(groups[0]!.matchType).toBe('same-origin-user');

    const result = mergeLogins([older, newer], { strategy: 'keep-newest' });
    expect(result.merged.password).toBe('NewUltraStrong!Password#2026');
    expect(result.merged.passwordHistory.length).toBe(1);
    expect(result.merged.passwordHistory[0]!.password).toBe('OldWeakPassword1!');
    expect(result.merged.passwordHistory[0]!.source).toBe('merge');
    expect(result.merged.favorite).toBe(true);
    expect(result.merged.tags).toEqual(['Work', 'Legacy', 'Primary']);
    expect(result.merged.notes).toContain('Current note');
    expect(result.merged.notes).toContain('Legacy note');
    expect(result.trashedIds).toEqual([older.id]);
  });

  it('supports keep-stronger strategy when older password is stronger', () => {
    const strongOld = makeLogin({
      id: '11111111-1111-1111-1111-111111111111',
      password: 'V3ry!Str0ng#R4nd0m$Passw0rd2026',
      updatedAt: '2026-09-01T10:00:00.000Z',
    });
    const weakNew = makeLogin({
      id: '22222222-2222-2222-2222-222222222222',
      password: 'short',
      updatedAt: '2026-12-01T10:00:00.000Z',
    });

    const result = mergeLogins([strongOld, weakNew], { strategy: 'keep-stronger' });
    expect(result.merged.password).toBe(strongOld.password);
    expect(result.merged.passwordHistory[0]!.password).toBe('short');
  });

  it('detects and merges duplicate bookmarks by canonical URL', () => {
    const b1 = makeBookmark({
      id: 'aaaa1111-1111-1111-1111-111111111111',
      url: 'https://example.com/guide?utm_source=tw',
      canonicalUrl: canonicalizeBookmarkUrl('https://example.com/guide?utm_source=tw'),
      tags: ['dev'],
      favorite: true,
    });
    const b2 = makeBookmark({
      id: 'bbbb2222-2222-2222-2222-222222222222',
      url: 'https://example.com/guide/',
      canonicalUrl: canonicalizeBookmarkUrl('https://example.com/guide/'),
      tags: ['Dev', 'docs'],
      description: 'Helpful guide',
      updatedAt: '2026-12-05T10:00:00.000Z',
    });

    const groups = findDuplicateBookmarkGroups([b1, b2]);
    expect(groups.length).toBe(1);
    const merged = mergeBookmarks([b1, b2]);
    expect(merged.merged.favorite).toBe(true);
    expect(merged.merged.tags).toEqual(['dev', 'docs']);
    expect(merged.merged.description).toBe('Helpful guide');
    expect(merged.trashedIds).toEqual([b1.id]);
  });
});

describe('vault health and sync conflict logic', () => {
  it('computes health score and flags weak, reused, http, and duplicate logins', () => {
    const items = [
      makeLogin({ id: '1', password: 'password123', url: 'http://legacy.example.com' }),
      makeLogin({ id: '2', password: 'password123', url: 'http://legacy.example.com' }),
      makeLogin({ id: '3', password: 'Un!que$Strong#Password2026' }),
    ];
    const report = analyzeVaultHealth(items);
    expect(report.weakLogins.length).toBe(2);
    expect(report.reusedGroups.length).toBe(1);
    expect(report.insecureHttpLogins.length).toBe(2);
    expect(report.duplicateGroups.length).toBe(1);
    expect(report.score).toBeLessThan(70);
  });

  it('flags concurrent password conflicts instead of silently overwriting', () => {
    const local = makeLogin({
      id: '1',
      password: 'LocalPassword!1',
      version: 2,
      updatedAt: '2026-12-01T10:00:00.000Z',
    });
    const remote = makeLogin({
      id: '1',
      password: 'RemotePassword!2',
      version: 2,
      updatedAt: '2026-12-01T10:05:00.000Z',
    });
    const res = resolveItemConflict(local, remote);
    expect(res.conflict?.reason).toBe('password-conflict');
  });

  it('prevents circular folder hierarchies', () => {
    const folders = [
      { id: 'a', parentId: null },
      { id: 'b', parentId: 'a' },
      { id: 'c', parentId: 'b' },
    ];
    expect(wouldCreateFolderCycle(folders, 'a', 'c')).toBe(true);
    expect(wouldCreateFolderCycle(folders, 'c', 'a')).toBe(false);
  });
});

describe('qr pairing uri validation', () => {
  it('validates clean short-lived pairing URI and rejects secrets/expired', () => {
    const now = Date.now();
    const uri = buildPairingUri({
      version: 1,
      sessionId: 'session-123456',
      initiatorPublicKey: 'A'.repeat(48),
      nonce: 'B'.repeat(24),
      expiresAt: now + 90_000,
      deviceName: 'Chrome Desktop',
    });
    const parsed = parseAndValidatePairingUri(uri, now);
    expect(parsed.ok).toBe(true);

    const expired = parseAndValidatePairingUri(uri, now + 120_000);
    expect(expired.ok).toBe(false);

    const withSecret = `${uri}&masterPassword=leak`;
    const rejected = parseAndValidatePairingUri(withSecret, now);
    expect(rejected.ok).toBe(false);
  });
});
