export type BrowserFamily = 'chrome' | 'brave' | 'firefox' | 'edge' | 'other';

export interface BrowserCapabilities {
  family: BrowserFamily;
  supportsSidePanel: boolean;
  supportsClipboardWrite: boolean;
  supportsWebCrypto: boolean;
  supportsIndexedDB: boolean;
  supportsExtensionRuntime: boolean;
}

export async function detectBrowserFamily(): Promise<BrowserFamily> {
  if (typeof navigator === 'undefined') return 'other';
  const nav = navigator as Navigator & { brave?: { isBrave?: () => Promise<boolean> } };
  try {
    if (nav.brave?.isBrave && (await nav.brave.isBrave())) {
      return 'brave';
    }
  } catch {
    // Ignore Brave detection failures
  }
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('firefox/')) return 'firefox';
  if (ua.includes('edg/')) return 'edge';
  if (ua.includes('chrome/')) return 'chrome';
  return 'other';
}

export async function getBrowserCapabilities(): Promise<BrowserCapabilities> {
  const family = await detectBrowserFamily();
  const g = globalThis as {
    chrome?: { sidePanel?: { open?: unknown }; runtime?: { id?: string } };
    browser?: { sidebarAction?: { open?: unknown }; runtime?: { id?: string } };
  };
  return {
    family,
    supportsSidePanel: Boolean(g.chrome?.sidePanel?.open || g.browser?.sidebarAction?.open),
    supportsClipboardWrite: typeof navigator !== 'undefined' && Boolean(navigator.clipboard?.writeText),
    supportsWebCrypto: typeof globalThis.crypto?.subtle !== 'undefined',
    supportsIndexedDB: typeof globalThis.indexedDB !== 'undefined',
    supportsExtensionRuntime: Boolean(g.chrome?.runtime?.id || g.browser?.runtime?.id),
  };
}

export interface StorageAreaLike {
  get<T = Record<string, unknown>>(keys: string | string[]): Promise<T>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

/**
 * Returns the browser extension local storage area when running inside an extension,
 * or null in standard web contexts. Never uses chrome.storage.sync for secrets.
 */
export function getExtensionLocalStorage(): StorageAreaLike | null {
  const g = globalThis as {
    chrome?: { storage?: { local?: StorageAreaLike } };
    browser?: { storage?: { local?: StorageAreaLike } };
  };
  return g.browser?.storage?.local ?? g.chrome?.storage?.local ?? null;
}

export async function copyToClipboardWithAutoClear(
  text: string,
  clearAfterSeconds: number,
  onClearScheduled?: (clearAtMs: number) => void,
): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    return false;
  }
  await navigator.clipboard.writeText(text);
  if (clearAfterSeconds > 0) {
    const clearAt = Date.now() + clearAfterSeconds * 1000;
    onClearScheduled?.(clearAt);
    setTimeout(async () => {
      try {
        const current = navigator.clipboard.readText
          ? await navigator.clipboard.readText().catch(() => null)
          : null;
        if (current === null || current === text) {
          await navigator.clipboard.writeText('');
        }
      } catch {
        // Clipboard access may fail if tab lost focus; documented caveat
      }
    }, clearAfterSeconds * 1000);
  }
  return true;
}
