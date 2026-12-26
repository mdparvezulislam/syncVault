import { estimatePasswordStrength } from './password';
import { findDuplicateLoginGroups, type DuplicateLoginGroup } from './merge';
import { isInsecureHttpUrl } from './url';
import type { LoginItem } from './types';

export interface VaultHealthReport {
  score: number; // 0-100
  totalLogins: number;
  strongCount: number;
  weakLogins: LoginItem[];
  reusedGroups: Array<{ passwordHashKey: string; items: LoginItem[] }>;
  oldLogins: LoginItem[];
  insecureHttpLogins: LoginItem[];
  missingTotpLogins: LoginItem[];
  duplicateGroups: DuplicateLoginGroup[];
}

const OLD_PASSWORD_DAYS = 180;

/**
 * Computes a 100% local Vault Health / Security Audit report.
 * Never transmits any password or hash over the network.
 */
export function analyzeVaultHealth(
  logins: LoginItem[],
  options?: { nowMs?: number },
): VaultHealthReport {
  const active = logins.filter((l) => !l.deletedAt && !l.archived);
  const nowMs = options?.nowMs ?? Date.now();
  const oldCutoffMs = nowMs - OLD_PASSWORD_DAYS * 24 * 60 * 60 * 1000;

  const weakLogins: LoginItem[] = [];
  const oldLogins: LoginItem[] = [];
  const insecureHttpLogins: LoginItem[] = [];
  const missingTotpLogins: LoginItem[] = [];
  const byPassword = new Map<string, LoginItem[]>();
  let strongCount = 0;

  for (const item of active) {
    const strength = estimatePasswordStrength(item.password);
    if (strength.score <= 1) {
      weakLogins.push(item);
    } else if (strength.score >= 3) {
      strongCount += 1;
    }

    if (item.password) {
      const list = byPassword.get(item.password) ?? [];
      list.push(item);
      byPassword.set(item.password, list);
    }

    const changedMs = Date.parse(item.passwordChangedAt || item.updatedAt);
    if (Number.isFinite(changedMs) && changedMs < oldCutoffMs) {
      oldLogins.push(item);
    }

    if (isInsecureHttpUrl(item.url)) {
      insecureHttpLogins.push(item);
    }

    if (!item.totp) {
      missingTotpLogins.push(item);
    }
  }

  const reusedGroups: Array<{ passwordHashKey: string; items: LoginItem[] }> = [];
  let reusedCount = 0;
  let groupIndex = 0;
  for (const items of byPassword.values()) {
    if (items.length > 1) {
      groupIndex += 1;
      reusedGroups.push({ passwordHashKey: `reuse-${groupIndex}`, items });
      reusedCount += items.length;
    }
  }

  const duplicateGroups = findDuplicateLoginGroups(active);

  if (active.length === 0) {
    return {
      score: 100,
      totalLogins: 0,
      strongCount: 0,
      weakLogins: [],
      reusedGroups: [],
      oldLogins: [],
      insecureHttpLogins: [],
      missingTotpLogins: [],
      duplicateGroups: [],
    };
  }

  const weakPenalty = (weakLogins.length / active.length) * 45;
  const reusePenalty = (reusedCount / active.length) * 35;
  const oldPenalty = (oldLogins.length / active.length) * 10;
  const httpPenalty = (insecureHttpLogins.length / active.length) * 10;
  const dupPenalty = Math.min(10, duplicateGroups.length * 2);

  const score = Math.max(
    0,
    Math.min(100, Math.round(100 - weakPenalty - reusePenalty - oldPenalty - httpPenalty - dupPenalty)),
  );

  return {
    score,
    totalLogins: active.length,
    strongCount,
    weakLogins,
    reusedGroups,
    oldLogins,
    insecureHttpLogins,
    missingTotpLogins,
    duplicateGroups,
  };
}
