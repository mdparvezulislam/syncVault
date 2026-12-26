import { extractDomainLabel, isSafeForAutofill } from '@syncvault/core';

/**
 * SyncVault v0.5 Inline Autofill, Shortcut & Smart Capture
 * - Alt+Shift+L (Option+Shift+L): Instant autofill on current site with zero clicks!
 * - Clean Shadow-DOM dropdown when focusing login fields.
 * - Sleek non-intrusive toast confirmation after autofill.
 * - React/Next.js/Vue compatible native value setter.
 */

interface MatchedLogin {
  id: string;
  title: string;
  username: string;
  password: string;
}

function isElementVisible(el: HTMLInputElement): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  const style = window.getComputedStyle(el);
  return style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
}

function setNativeValue(el: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  if (setter) {
    setter.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function findPasswordInput(root: ParentNode = document): HTMLInputElement | undefined {
  return [...root.querySelectorAll<HTMLInputElement>('input[type="password"]')].find(
    (el) => !el.disabled && !el.readOnly && isElementVisible(el),
  );
}

function findUsernameInput(pwInput: HTMLInputElement): HTMLInputElement | undefined {
  const form = pwInput.form ?? document;
  const candidates = [
    ...form.querySelectorAll<HTMLInputElement>(
      'input[type="email"], input[autocomplete*="username"], input[name*="user" i], input[name*="email" i], input[name*="phone" i], input[type="tel"], input[type="text"]',
    ),
  ].filter((el) => el !== pwInput && !el.disabled && !el.readOnly && isElementVisible(el));
  return candidates[0];
}

function showPageToast(text: string): void {
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.bottom = '20px';
  host.style.right = '20px';
  host.style.zIndex = '2147483647';
  const shadow = host.attachShadow({ mode: 'open' });
  const pill = document.createElement('div');
  pill.textContent = text;
  pill.style.cssText =
    'font-family:-apple-system,BlinkMacSystemFont,Inter,sans-serif;background:#09090b;color:#fff;font-size:12px;font-weight:600;padding:8px 13px;border-radius:999px;box-shadow:0 10px 24px rgba(0,0,0,0.28);display:flex;align-items:center;gap:6px;';
  shadow.appendChild(pill);
  document.body.appendChild(host);
  setTimeout(() => host.remove(), 2200);
}

export function fillLoginForm(username: string, password: string, allowHttp = false): boolean {
  if (!isSafeForAutofill(window.location.href, { allowHttp })) {
    return false;
  }
  const pwInput = findPasswordInput();
  if (!pwInput) return false;

  const userInput = findUsernameInput(pwInput);
  if (userInput && username) {
    userInput.focus();
    setNativeValue(userInput, username);
  }
  pwInput.focus();
  setNativeValue(pwInput, password);
  return true;
}

const g = globalThis as {
  __syncvaultInjectedV5?: boolean;
  chrome?: {
    runtime?: {
      sendMessage?: (msg: unknown, cb?: (res: unknown) => void) => void;
      onMessage?: {
        addListener: (
          cb: (
            msg: { type?: string; username?: string; password?: string; allowHttp?: boolean },
            sender: unknown,
            sendResponse: (res: unknown) => void,
          ) => boolean | void,
        ) => void;
      };
    };
  };
};

if (!g.__syncvaultInjectedV5) {
  g.__syncvaultInjectedV5 = true;

  let activeMenuHost: HTMLDivElement | null = null;

  const closeMenu = () => {
    activeMenuHost?.remove();
    activeMenuHost = null;
  };

  const requestMatches = (cb: (matches: MatchedLogin[], unlocked: boolean) => void) => {
    try {
      g.chrome?.runtime?.sendMessage?.(
        { type: 'SYNCVAULT_GET_MATCHES', url: window.location.href },
        (res: unknown) => {
          const data = res as { unlocked?: boolean; matches?: MatchedLogin[] } | undefined;
          cb(Array.isArray(data?.matches) ? data.matches : [], Boolean(data?.unlocked));
        },
      );
    } catch {
      // Ignore invalidated extension context
    }
  };

  const renderInlineDropdown = (anchor: HTMLInputElement, matches: MatchedLogin[]) => {
    closeMenu();
    if (matches.length === 0) return;

    const rect = anchor.getBoundingClientRect();
    const host = document.createElement('div');
    host.style.position = 'fixed';
    host.style.top = `${Math.min(window.innerHeight - 200, rect.bottom + 5)}px`;
    host.style.left = `${Math.max(8, Math.min(window.innerWidth - 290, rect.left))}px`;
    host.style.width = `${Math.max(248, Math.min(340, rect.width))}px`;
    host.style.zIndex = '2147483647';

    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      .box {
        font-family: -apple-system, BlinkMacSystemFont, 'Inter', sans-serif;
        background: #ffffff;
        border: 1px solid rgba(15, 23, 42, 0.14);
        border-radius: 11px;
        box-shadow: 0 14px 36px -6px rgba(9, 9, 11, 0.24);
        overflow: hidden;
      }
      .hdr {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: #059669;
        padding: 7px 11px 6px;
        background: #fafafb;
        border-bottom: 1px solid rgba(15, 23, 42, 0.07);
      }
      .hint { color: #71717a; font-weight: 600; text-transform: none; letter-spacing: 0; }
      button {
        width: 100%;
        border: none;
        border-bottom: 1px solid rgba(15, 23, 42, 0.06);
        background: #fff;
        padding: 8.5px 11px;
        text-align: left;
        cursor: pointer;
        display: flex;
        align-items: center;
        gap: 9px;
      }
      button:last-child { border-bottom: none; }
      button:hover { background: #f4f4f5; }
      .av {
        width: 26px; height: 26px; border-radius: 7px;
        background: rgba(5, 150, 105, 0.12); color: #059669;
        display: grid; place-items: center; font-weight: 700; font-size: 11px; flex-shrink: 0;
      }
      .meta { min-width: 0; }
      .t { font-size: 12.5px; font-weight: 600; color: #09090b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .u { font-size: 11px; color: #71717a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    `;
    shadow.appendChild(style);

    const box = document.createElement('div');
    box.className = 'box';
    const hdr = document.createElement('div');
    hdr.className = 'hdr';
    const lbl = document.createElement('span');
    lbl.textContent = 'SyncVault Autofill';
    const hint = document.createElement('span');
    hint.className = 'hint';
    hint.textContent = 'Alt+Shift+L';
    hdr.appendChild(lbl);
    hdr.appendChild(hint);
    box.appendChild(hdr);

    for (const m of matches.slice(0, 5)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const av = document.createElement('div');
      av.className = 'av';
      av.textContent = (m.title || 'S').slice(0, 1).toUpperCase();
      const meta = document.createElement('div');
      meta.className = 'meta';
      const title = document.createElement('div');
      title.className = 't';
      title.textContent = m.title;
      const user = document.createElement('div');
      user.className = 'u';
      user.textContent = m.username || 'Saved login';
      meta.appendChild(title);
      meta.appendChild(user);
      btn.appendChild(av);
      btn.appendChild(meta);
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        if (fillLoginForm(m.username, m.password, true)) {
          showPageToast(`Filled · ${m.title}`);
        }
        closeMenu();
      });
      box.appendChild(btn);
    }

    shadow.appendChild(box);
    document.body.appendChild(host);
    activeMenuHost = host;
  };

  // Focus listener: inline suggestions dropdown
  document.addEventListener(
    'focusin',
    (e) => {
      const el = e.target;
      if (!(el instanceof HTMLInputElement)) return;
      const isLoginField =
        el.type === 'password' ||
        el.type === 'email' ||
        el.autocomplete?.includes('username') ||
        /user|email|login|phone/i.test(el.name || el.id || '');
      if (!isLoginField || !findPasswordInput()) return;

      requestMatches((matches, unlocked) => {
        if (unlocked && matches.length > 0) {
          renderInlineDropdown(el, matches);
        }
      });
    },
    true,
  );

  // Instant zero-click shortcut: Alt+Shift+L (Option+Shift+L on Mac)
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') {
        closeMenu();
        return;
      }
      if (e.altKey && e.shiftKey && e.key.toLowerCase() === 'l') {
        const pwInput = findPasswordInput();
        if (!pwInput) return;
        e.preventDefault();
        requestMatches((matches, unlocked) => {
          if (!unlocked) {
            showPageToast('Open SyncVault once to unlock');
            return;
          }
          if (matches.length === 0) {
            showPageToast('No saved login for this site');
            return;
          }
          const first = matches[0]!;
          if (fillLoginForm(first.username, first.password, true)) {
            showPageToast(`Filled · ${first.title}`);
          }
        });
      }
    },
    true,
  );

  document.addEventListener('mousedown', (e) => {
    if (activeMenuHost && e.target !== activeMenuHost && !(e.target instanceof HTMLInputElement)) {
      closeMenu();
    }
  });

  // Auto-capture newly submitted logins cleanly
  document.addEventListener(
    'submit',
    (event) => {
      if (!isSafeForAutofill(window.location.href, { allowHttp: true })) return;
      const form = event.target as HTMLFormElement | null;
      if (!form) return;
      const pwInput = form.querySelector<HTMLInputElement>('input[type="password"]');
      if (!pwInput?.value) return;
      const userInput = findUsernameInput(pwInput);
      try {
        g.chrome?.runtime?.sendMessage?.({
          type: 'SYNCVAULT_SAVE_LOGIN',
          url: window.location.href,
          title: document.title?.trim() || extractDomainLabel(window.location.href),
          username: userInput?.value?.trim() ?? '',
          password: pwInput.value,
        });
      } catch {
        // Ignore
      }
    },
    true,
  );

  // Explicit Fill button from Popup / Side Panel
  g.chrome?.runtime?.onMessage?.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'SYNCVAULT_FILL_LOGIN' && typeof msg.password === 'string') {
      const filled = fillLoginForm(msg.username ?? '', msg.password, true);
      if (filled) showPageToast('Filled by SyncVault');
      sendResponse({ ok: filled });
      return true;
    }
    return false;
  });
}
