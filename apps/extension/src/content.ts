import { isSafeForAutofill } from '@syncvault/core';

/**
 * Conservative, user-triggered autofill script.
 * - Never receives vault keys or the full vault list.
 * - Never fills hidden/offscreen inputs or unsafe schemes.
 * - Never logs credential values or reads unrelated page contents.
 */
function isElementVisible(el: HTMLInputElement): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  const style = window.getComputedStyle(el);
  return style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
}

export function fillLoginForm(username: string, password: string, allowHttp = false): boolean {
  if (!isSafeForAutofill(window.location.href, { allowHttp })) {
    return false;
  }

  const passwordInputs = [...document.querySelectorAll<HTMLInputElement>('input[type="password"]')].filter(
    (el) => !el.disabled && !el.readOnly && isElementVisible(el),
  );
  const pwInput = passwordInputs[0];
  if (!pwInput) return false;

  const form = pwInput.form ?? document;
  const userCandidates = [
    ...form.querySelectorAll<HTMLInputElement>(
      'input[type="email"], input[autocomplete*="username"], input[name*="user" i], input[name*="email" i], input[type="text"]',
    ),
  ].filter((el) => el !== pwInput && !el.disabled && !el.readOnly && isElementVisible(el));

  const userInput = userCandidates[0];
  if (userInput && username) {
    userInput.focus();
    userInput.value = username;
    userInput.dispatchEvent(new Event('input', { bubbles: true }));
    userInput.dispatchEvent(new Event('change', { bubbles: true }));
  }

  pwInput.focus();
  pwInput.value = password;
  pwInput.dispatchEvent(new Event('input', { bubbles: true }));
  pwInput.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

const g = globalThis as {
  chrome?: {
    runtime?: {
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

g.chrome?.runtime?.onMessage?.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'SYNCVAULT_FILL_LOGIN' && typeof msg.password === 'string') {
    const filled = fillLoginForm(msg.username ?? '', msg.password, Boolean(msg.allowHttp));
    sendResponse({ ok: filled });
    return true;
  }
  return false;
});
