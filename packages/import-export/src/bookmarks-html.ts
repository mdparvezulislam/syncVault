import {
  canonicalizeBookmarkUrl,
  parseSafeUrl,
  type Bookmark,
  type Folder,
} from '@syncvault/core';

export interface ParsedBookmarkImport {
  bookmarks: Bookmark[];
  folders: Folder[];
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function unescapeHtml(str: string): string {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/**
 * Parses Netscape Bookmark HTML format (Chrome, Brave, Firefox, Edge, Safari)
 * while preserving folder hierarchy and order. Uses regex line scanning so it
 * works identically in Node tests and browsers without innerHTML/XSS risks.
 */
export function parseNetscapeBookmarksHtml(html: string): ParsedBookmarkImport {
  const now = new Date().toISOString();
  const folders: Folder[] = [];
  const bookmarks: Bookmark[] = [];
  const folderStack: Array<string | null> = [null];
  let pendingBookmark: Bookmark | null = null;
  let order = 0;

  const lines = html.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (/^<DL>/i.test(line)) {
      continue;
    }

    if (/^<\/DL>/i.test(line)) {
      if (folderStack.length > 1) folderStack.pop();
      pendingBookmark = null;
      continue;
    }

    const folderMatch = line.match(/<DT><H3[^>]*>(.*?)<\/H3>/i);
    if (folderMatch) {
      const name = unescapeHtml(folderMatch[1]!.trim()) || 'Imported Folder';
      const parentId = folderStack[folderStack.length - 1] ?? null;
      const folder: Folder = {
        id: crypto.randomUUID(),
        type: 'folder',
        name,
        parentId,
        scope: 'bookmark',
        order: folders.length,
        createdAt: now,
        updatedAt: now,
        version: 1,
        deletedAt: null,
      };
      folders.push(folder);
      folderStack.push(folder.id);
      pendingBookmark = null;
      continue;
    }

    const linkMatch = line.match(/<DT><A\s+([^>]*)>(.*?)<\/A>/i);
    if (linkMatch) {
      const attrs = linkMatch[1] ?? '';
      const hrefMatch = attrs.match(/HREF="([^"]*)"/i);
      const rawUrl = hrefMatch ? unescapeHtml(hrefMatch[1]!) : '';
      const safe = parseSafeUrl(rawUrl);
      if (!safe) continue;

      const tagsMatch = attrs.match(/TAGS="([^"]*)"/i);
      const tags = tagsMatch
        ? tagsMatch[1]!
            .split(',')
            .map((t) => unescapeHtml(t.trim()))
            .filter(Boolean)
        : [];
      const title = unescapeHtml((linkMatch[2] ?? '').trim()) || safe.hostname;

      const bm: Bookmark = {
        id: crypto.randomUUID(),
        type: 'bookmark',
        title,
        url: safe.toString(),
        canonicalUrl: canonicalizeBookmarkUrl(safe.toString()),
        description: '',
        folderId: folderStack[folderStack.length - 1] ?? null,
        tags,
        favorite: false,
        order: order++,
        createdAt: now,
        updatedAt: now,
        version: 1,
        archived: false,
        deletedAt: null,
      };
      bookmarks.push(bm);
      pendingBookmark = bm;
      continue;
    }

    const ddMatch = line.match(/^<DD>(.*)$/i);
    if (ddMatch && pendingBookmark) {
      pendingBookmark.description = unescapeHtml(ddMatch[1]!.trim());
    }
  }

  return { bookmarks, folders };
}

/**
 * Exports bookmarks and folder hierarchy to standard Netscape Bookmark HTML.
 */
export function exportBookmarksToNetscapeHtml(
  bookmarks: Bookmark[],
  folders: Folder[],
): string {
  const activeBookmarks = bookmarks.filter((b) => !b.deletedAt);
  const activeFolders = folders.filter(
    (f) => !f.deletedAt && (f.scope === 'bookmark' || f.scope === 'all'),
  );

  const lines: string[] = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<!-- This is an automatically generated file from SyncVault. -->',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>',
  ];

  const renderFolder = (parentId: string | null, indent: string) => {
    const childFolders = activeFolders
      .filter((f) => f.parentId === parentId)
      .sort((a, b) => a.order - b.order);
    const childBookmarks = activeBookmarks
      .filter((b) => b.folderId === parentId)
      .sort((a, b) => a.order - b.order);

    for (const bm of childBookmarks) {
      const safe = parseSafeUrl(bm.url);
      if (!safe) continue;
      const tagsAttr = bm.tags.length > 0 ? ` TAGS="${escapeHtml(bm.tags.join(','))}"` : '';
      lines.push(`${indent}<DT><A HREF="${escapeHtml(safe.toString())}"${tagsAttr}>${escapeHtml(bm.title)}</A>`);
      if (bm.description) {
        lines.push(`${indent}<DD>${escapeHtml(bm.description)}`);
      }
    }

    for (const folder of childFolders) {
      lines.push(`${indent}<DT><H3>${escapeHtml(folder.name)}</H3>`);
      lines.push(`${indent}<DL><p>`);
      renderFolder(folder.id, `${indent}    `);
      lines.push(`${indent}</DL><p>`);
    }
  };

  renderFolder(null, '    ');
  lines.push('</DL><p>');
  return lines.join('\n');
}
