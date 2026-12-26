import { canonicalizeBookmarkUrl, parseSafeUrl, type Bookmark } from '@syncvault/core';

/**
 * Extension-local storage helpers.
 * - chrome.storage.local: persistent encrypted vault envelopes & preferences.
 * - chrome.storage.session: ephemeral stay-unlocked session state (cleared on browser exit).
 * Never uses chrome.storage.sync for secrets.
 */
interface ChromeStorageArea {
  get: (keys: string | string[]) => Promise<Record<string, unknown>>;
  set: (items: Record<string, unknown>) => Promise<void>;
  remove: (keys: string | string[]) => Promise<void>;
}

function getLocalArea(): ChromeStorageArea | null {
  const g = globalThis as {
    chrome?: { storage?: { local?: ChromeStorageArea } };
    browser?: { storage?: { local?: ChromeStorageArea } };
  };
  return g.browser?.storage?.local ?? g.chrome?.storage?.local ?? null;
}

function getSessionArea(): ChromeStorageArea | null {
  const g = globalThis as {
    chrome?: { storage?: { session?: ChromeStorageArea } };
    browser?: { storage?: { session?: ChromeStorageArea } };
  };
  return g.browser?.storage?.session ?? g.chrome?.storage?.session ?? null;
}

export async function readLocalString(key: string): Promise<string | null> {
  const area = getLocalArea();
  if (area) {
    try {
      const res = await area.get(key);
      return typeof res[key] === 'string' ? (res[key] as string) : null;
    } catch {
      return null;
    }
  }
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export async function writeLocalString(key: string, value: string): Promise<void> {
  const area = getLocalArea();
  if (area) {
    await area.set({ [key]: value });
    return;
  }
  localStorage.setItem(key, value);
}

export async function removeLocalKeys(keys: string[]): Promise<void> {
  const area = getLocalArea();
  if (area) {
    await area.remove(keys);
    return;
  }
  for (const k of keys) localStorage.removeItem(k);
}

export async function readSessionString(key: string): Promise<string | null> {
  const area = getSessionArea();
  if (area) {
    try {
      const res = await area.get(key);
      return typeof res[key] === 'string' ? (res[key] as string) : null;
    } catch {
      return null;
    }
  }
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export async function writeSessionString(key: string, value: string): Promise<void> {
  const area = getSessionArea();
  if (area) {
    try {
      await area.set({ [key]: value });
      return;
    } catch {
      // Fall through
    }
  }
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Ignore
  }
}

export async function removeSessionKeys(keys: string[]): Promise<void> {
  const area = getSessionArea();
  if (area) {
    try {
      await area.remove(keys);
      return;
    } catch {
      // Fall through
    }
  }
  try {
    for (const k of keys) sessionStorage.removeItem(k);
  } catch {
    // Ignore
  }
}

export async function getActiveTabInfo(): Promise<{ id: number; url: string; title: string } | null> {
  const g = globalThis as {
    chrome?: {
      tabs?: {
        query: (q: { active: boolean; currentWindow: boolean }) => Promise<Array<{ id?: number; url?: string; title?: string }>>;
      };
    };
  };
  try {
    const tabs = await g.chrome?.tabs?.query({ active: true, currentWindow: true });
    const tab = tabs?.[0];
    if (tab?.id && tab.url) {
      return { id: tab.id, url: tab.url, title: tab.title ?? tab.url };
    }
  } catch {
    // Ignore outside extension context
  }
  return null;
}

export async function fillActiveTabLogin(
  username: string,
  password: string,
): Promise<{ ok: boolean; reason?: string }> {
  const g = globalThis as {
    chrome?: {
      scripting?: {
        executeScript: (opts: { target: { tabId: number }; files: string[] }) => Promise<unknown>;
      };
      tabs?: {
        sendMessage: (tabId: number, msg: unknown) => Promise<{ ok?: boolean }>;
      };
    };
  };
  const tab = await getActiveTabInfo();
  if (!tab) return { ok: false, reason: 'Open a website tab first' };
  if (!/^https?:/i.test(tab.url)) {
    return { ok: false, reason: 'Cannot autofill browser internal pages' };
  }
  try {
    await g.chrome?.scripting?.executeScript({
      target: { tabId: tab.id },
      files: ['content.js'],
    });
    const res = await g.chrome?.tabs?.sendMessage(tab.id, {
      type: 'SYNCVAULT_FILL_LOGIN',
      username,
      password,
      allowHttp: false,
    });
    return res?.ok ? { ok: true } : { ok: false, reason: 'No visible login form found' };
  } catch {
    return { ok: false, reason: 'Cannot access this page (HTTPS login required)' };
  }
}

export async function attachLoginWatcherToActiveTab(): Promise<boolean> {
  const g = globalThis as {
    chrome?: {
      scripting?: {
        executeScript: (opts: { target: { tabId: number }; files: string[] }) => Promise<unknown>;
      };
    };
  };
  const tab = await getActiveTabInfo();
  if (!tab || !/^https:/i.test(tab.url)) return false;
  try {
    await g.chrome?.scripting?.executeScript({
      target: { tabId: tab.id },
      files: ['content.js'],
    });
    return true;
  } catch {
    return false;
  }
}

interface BookmarkTreeNode {
  id: string;
  title: string;
  url?: string;
  children?: BookmarkTreeNode[];
}

/**
 * Imports all real bookmarks from Chrome/Brave using the official chrome.bookmarks API.
 * Skips unsafe schemes and returns normalized Bookmark records ready for dedupe/merge.
 */
export async function importBrowserBookmarks(): Promise<Bookmark[]> {
  const g = globalThis as {
    chrome?: { bookmarks?: { getTree: () => Promise<BookmarkTreeNode[]> } };
    browser?: { bookmarks?: { getTree: () => Promise<BookmarkTreeNode[]> } };
  };
  const api = g.browser?.bookmarks ?? g.chrome?.bookmarks;
  if (!api?.getTree) return [];

  const tree = await api.getTree();
  const now = new Date().toISOString();
  const results: Bookmark[] = [];
  let order = 0;

  const walk = (nodes: BookmarkTreeNode[], folderTag?: string) => {
    for (const node of nodes) {
      if (node.url) {
        const safe = parseSafeUrl(node.url);
        if (!safe) continue;
        results.push({
          id: crypto.randomUUID(),
          type: 'bookmark',
          title: node.title?.trim() || safe.hostname,
          url: safe.toString(),
          canonicalUrl: canonicalizeBookmarkUrl(safe.toString()),
          description: '',
          folderId: null,
          tags: folderTag ? [folderTag] : ['browser'],
          favorite: false,
          sourceBrowser: 'browser-sync',
          order: order++,
          createdAt: now,
          updatedAt: now,
          version: 1,
          archived: false,
          deletedAt: null,
        });
      } else if (node.children?.length) {
        const nextTag = node.title?.trim() && node.title !== 'Bookmarks bar' && node.title !== 'Other bookmarks'
          ? node.title.trim()
          : folderTag;
        walk(node.children, nextTag);
      }
    }
  };

  walk(tree);
  return results;
}

export async function openBrowserPasswordExportPage(): Promise<void> {
  const g = globalThis as {
    chrome?: { tabs?: { create: (opts: { url: string }) => Promise<unknown> } };
  };
  const nav = navigator as Navigator & { brave?: { isBrave?: () => Promise<boolean> } };
  let isBrave = false;
  try {
    isBrave = Boolean(nav.brave?.isBrave && (await nav.brave.isBrave()));
  } catch {
    isBrave = false;
  }
  const url = isBrave ? 'brave://password-manager/settings' : 'chrome://password-manager/settings';
  try {
    await g.chrome?.tabs?.create({ url });
  } catch {
    window.open(url, '_blank', 'noreferrer');
  }
}

export async function openSidePanelIfSupported(): Promise<boolean> {
  const g = globalThis as {
    chrome?: {
      windows?: { getCurrent: () => Promise<{ id?: number }> };
      sidePanel?: { open: (opts: { windowId: number }) => Promise<void> };
    };
  };
  try {
    const win = await g.chrome?.windows?.getCurrent();
    if (win?.id && g.chrome?.sidePanel?.open) {
      await g.chrome.sidePanel.open({ windowId: win.id });
      return true;
    }
  } catch {
    // Ignore
  }
  return false;
}
