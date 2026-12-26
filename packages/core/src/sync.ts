import type { ConflictRecord, VaultItem } from './types';

export interface MergeDecision {
  winner: VaultItem | null;
  conflict: ConflictRecord | null;
}

/**
 * Deterministic client-side conflict resolver for E2EE sync.
 * Server never merges plaintext records; clients decrypt and run this logic.
 */
export function resolveItemConflict(
  local: VaultItem | null,
  remote: VaultItem,
  nowIso: string = new Date().toISOString(),
): MergeDecision {
  if (!local) {
    return { winner: remote, conflict: null };
  }

  // Delete vs update: never silently resurrect or silently drop meaningful edits
  if (local.deletedAt && !remote.deletedAt && remote.version > local.version) {
    return {
      winner: local,
      conflict: {
        id: `conflict-${remote.id}-${Date.now()}`,
        recordId: remote.id,
        recordType: remote.type,
        reason: 'delete-vs-update',
        localItem: local,
        remoteItem: remote,
        detectedAt: nowIso,
        resolved: false,
      },
    };
  }

  if (!local.deletedAt && remote.deletedAt && local.version > remote.version) {
    return {
      winner: local,
      conflict: {
        id: `conflict-${remote.id}-${Date.now()}`,
        recordId: remote.id,
        recordType: remote.type,
        reason: 'delete-vs-update',
        localItem: local,
        remoteItem: remote,
        detectedAt: nowIso,
        resolved: false,
      },
    };
  }

  // Concurrent password change at same base version -> preserve both via conflict
  if (
    local.type === 'login' &&
    remote.type === 'login' &&
    local.password !== remote.password &&
    local.version === remote.version &&
    local.updatedAt !== remote.updatedAt
  ) {
    const newest = Date.parse(remote.updatedAt) >= Date.parse(local.updatedAt) ? remote : local;
    return {
      winner: newest,
      conflict: {
        id: `conflict-${remote.id}-${Date.now()}`,
        recordId: remote.id,
        recordType: 'login',
        reason: 'password-conflict',
        localItem: local,
        remoteItem: remote,
        detectedAt: nowIso,
        resolved: false,
      },
    };
  }

  // Higher version wins
  if (remote.version > local.version) {
    return { winner: remote, conflict: null };
  }
  if (local.version > remote.version) {
    return { winner: local, conflict: null };
  }

  // Same version fallback: newer advisory timestamp wins deterministically
  const remoteWins = Date.parse(remote.updatedAt) >= Date.parse(local.updatedAt);
  return { winner: remoteWins ? remote : local, conflict: null };
}

/**
 * Prevents circular folder hierarchies when moving a folder.
 */
export function wouldCreateFolderCycle(
  folders: Array<{ id: string; parentId: string | null }>,
  folderId: string,
  newParentId: string | null,
): boolean {
  if (!newParentId) return false;
  if (folderId === newParentId) return true;

  const byId = new Map(folders.map((f) => [f.id, f.parentId]));
  let current: string | null = newParentId;
  const visited = new Set<string>();
  while (current) {
    if (current === folderId) return true;
    if (visited.has(current)) return true;
    visited.add(current);
    current = byId.get(current) ?? null;
  }
  return false;
}
