import { originsMatch, type DecryptedVault, type VaultKeyMetadata } from '@syncvault/core';
import { decryptJson, unlockVaultWithPassword } from '@syncvault/crypto-web';

const AUTO_LOCK_ALARM = 'syncvault-auto-lock';
const META_KEY = 'sv_ext_meta_v1';
const VAULT_KEY = 'sv_ext_vault_v1';
const QUICK_KEY_STORAGE = 'sv_ext_quick_pw_v1';
const SESSION_UNLOCK_KEY = 'sv_ext_session_pw_v1';
const PENDING_SAVES_KEY = 'sv_ext_pending_saves_v1';

interface PendingSave {
  url: string;
  title: string;
  username: string;
  password: string;
  capturedAt: string;
}

interface StorageArea {
  get: (keys: string | string[]) => Promise<Record<string, unknown>>;
  set: (obj: Record<string, unknown>) => Promise<void>;
}

interface ChromeLike {
  runtime?: {
    onInstalled?: { addListener: (cb: () => void) => void };
    onMessage?: {
      addListener: (
        cb: (
          msg: {
            type?: string;
            minutes?: number;
            url?: string;
            title?: string;
            username?: string;
            password?: string;
          },
          sender: { tab?: { url?: string } },
          sendResponse: (res: unknown) => void,
        ) => boolean | void,
      ) => void;
    };
  };
  alarms?: {
    create?: (name: string, opts: { delayInMinutes: number }) => void;
    clear?: (name: string) => void;
    onAlarm?: { addListener: (cb: (alarm: { name: string }) => void) => void };
  };
  storage?: {
    local?: StorageArea;
    session?: StorageArea;
  };
}

const ext = (globalThis as { chrome?: ChromeLike }).chrome;

ext?.alarms?.onAlarm?.addListener((alarm) => {
  if (alarm.name === AUTO_LOCK_ALARM) {
    ext?.storage?.local?.set({ syncvault_locked_at: Date.now() }).catch(() => {});
  }
});

/**
 * Decrypts the vault ONLY in the background worker and returns ONLY logins
 * matching the requesting tab's origin. Vault keys never leave background.
 */
async function getMatchingLoginsForUrl(pageUrl: string) {
  const local = ext?.storage?.local;
  if (!local) return { unlocked: false, matches: [] as Array<{ id: string; title: string; username: string; password: string }> };

  const data = await local.get([META_KEY, VAULT_KEY, QUICK_KEY_STORAGE]);
  const rawMeta = typeof data[META_KEY] === 'string' ? (data[META_KEY] as string) : null;
  const rawVault = typeof data[VAULT_KEY] === 'string' ? (data[VAULT_KEY] as string) : null;
  let pw = typeof data[QUICK_KEY_STORAGE] === 'string' ? (data[QUICK_KEY_STORAGE] as string) : null;

  if (!pw) {
    const sess = await ext?.storage?.session?.get(SESSION_UNLOCK_KEY);
    pw = typeof sess?.[SESSION_UNLOCK_KEY] === 'string' ? (sess[SESSION_UNLOCK_KEY] as string) : null;
  }

  if (!rawMeta || !rawVault || !pw) {
    return { unlocked: false, matches: [] };
  }

  const meta = JSON.parse(rawMeta) as VaultKeyMetadata;
  const keys = await unlockVaultWithPassword(pw, meta);
  const vault = await decryptJson<DecryptedVault>(keys.itemKey, JSON.parse(rawVault), {
    v: 1,
    purpose: 'ext-vault-snapshot',
    recordId: meta.vaultId,
    version: 1,
  });

  const matches = vault.logins
    .filter((l) => !l.deletedAt && originsMatch(l.url || l.origin, pageUrl, { allowSubdomains: true }))
    .map((l) => ({
      id: l.id,
      title: l.title,
      username: l.username,
      password: l.password,
    }));

  return { unlocked: true, matches };
}

ext?.runtime?.onMessage?.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'SYNCVAULT_PING') {
    sendResponse({ ok: true, service: 'syncvault-mv3-bg' });
    return true;
  }

  if (msg?.type === 'SYNCVAULT_SCHEDULE_LOCK') {
    const minutes = typeof msg.minutes === 'number' ? msg.minutes : 0;
    ext?.alarms?.clear?.(AUTO_LOCK_ALARM);
    if (minutes > 0) {
      ext?.alarms?.create?.(AUTO_LOCK_ALARM, { delayInMinutes: minutes });
    }
    sendResponse({ ok: true });
    return true;
  }

  if (msg?.type === 'SYNCVAULT_GET_MATCHES') {
    const pageUrl = sender.tab?.url || msg.url || '';
    void (async () => {
      try {
        const result = await getMatchingLoginsForUrl(pageUrl);
        sendResponse(result);
      } catch {
        sendResponse({ unlocked: false, matches: [] });
      }
    })();
    return true;
  }

  if (msg?.type === 'SYNCVAULT_SAVE_LOGIN' && msg.password && msg.url) {
    const entry: PendingSave = {
      url: String(msg.url),
      title: String(msg.title || msg.url),
      username: String(msg.username || ''),
      password: String(msg.password),
      capturedAt: new Date().toISOString(),
    };
    void (async () => {
      try {
        const current = await ext?.storage?.local?.get(PENDING_SAVES_KEY);
        const list: PendingSave[] = Array.isArray(current?.[PENDING_SAVES_KEY])
          ? (current![PENDING_SAVES_KEY] as PendingSave[])
          : [];
        const deduped = list.filter(
          (x) => !(x.url === entry.url && x.username === entry.username),
        );
        await ext?.storage?.local?.set({
          [PENDING_SAVES_KEY]: [entry, ...deduped].slice(0, 50),
        });
        sendResponse({ ok: true });
      } catch {
        sendResponse({ ok: false });
      }
    })();
    return true;
  }

  return false;
});
