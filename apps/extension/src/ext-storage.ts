/**
 * Extension-local encrypted envelope storage.
 * Uses chrome.storage.local when running inside the browser extension,
 * falling back to localStorage for standalone preview. Never uses storage.sync.
 */
interface ChromeStorageArea {
  get: (keys: string | string[]) => Promise<Record<string, unknown>>;
  set: (items: Record<string, unknown>) => Promise<void>;
  remove: (keys: string | string[]) => Promise<void>;
}

function getArea(): ChromeStorageArea | null {
  const g = globalThis as {
    chrome?: { storage?: { local?: ChromeStorageArea } };
    browser?: { storage?: { local?: ChromeStorageArea } };
  };
  return g.browser?.storage?.local ?? g.chrome?.storage?.local ?? null;
}

export async function readLocalString(key: string): Promise<string | null> {
  const area = getArea();
  if (area) {
    try {
      const res = await area.get(key);
      const val = res[key];
      return typeof val === 'string' ? val : null;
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
  const area = getArea();
  if (area) {
    await area.set({ [key]: value });
    return;
  }
  localStorage.setItem(key, value);
}

export async function removeLocalKeys(keys: string[]): Promise<void> {
  const area = getArea();
  if (area) {
    await area.remove(keys);
    return;
  }
  for (const k of keys) localStorage.removeItem(k);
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
        executeScript: (opts: {
          target: { tabId: number };
          files: string[];
        }) => Promise<unknown>;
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
    // Ignore if unavailable
  }
  return false;
}
