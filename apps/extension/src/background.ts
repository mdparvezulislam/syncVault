// SyncVault MV3 Background Service Worker
// Least-privilege message router & auto-lock alarm handler.
// Never logs credentials, keys, or plaintext vault payloads.

export {};

const AUTO_LOCK_ALARM = 'syncvault-auto-lock';

interface ChromeLike {
  runtime?: {
    onInstalled?: { addListener: (cb: () => void) => void };
    onMessage?: {
      addListener: (
        cb: (
          msg: { type?: string; minutes?: number },
          sender: unknown,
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
    local?: {
      set: (obj: Record<string, unknown>) => Promise<void>;
    };
  };
}

const ext = (globalThis as { chrome?: ChromeLike }).chrome;

ext?.runtime?.onInstalled?.addListener(() => {
  // Intentionally do not request broad host permissions on install.
});

ext?.alarms?.onAlarm?.addListener((alarm) => {
  if (alarm.name === AUTO_LOCK_ALARM) {
    ext?.storage?.local?.set({ syncvault_locked_at: Date.now() }).catch(() => {});
  }
});

ext?.runtime?.onMessage?.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'SYNCVAULT_PING') {
    sendResponse({ ok: true, service: 'syncvault-mv3-bg' });
    return true;
  }
  if (msg?.type === 'SYNCVAULT_SCHEDULE_LOCK') {
    const minutes = typeof msg.minutes === 'number' ? msg.minutes : 15;
    ext?.alarms?.clear?.(AUTO_LOCK_ALARM);
    if (minutes > 0) {
      ext?.alarms?.create?.(AUTO_LOCK_ALARM, { delayInMinutes: minutes });
    }
    sendResponse({ ok: true });
    return true;
  }
  return false;
});
