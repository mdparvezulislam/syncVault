import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bookmark as BookmarkIcon,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  GitMerge,
  History,
  KeyRound,
  Lock,
  Menu,
  Moon,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Star,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  analyzeVaultHealth,
  buildPairingUri,
  canonicalizeBookmarkUrl,
  estimatePasswordStrength,
  findDuplicateBookmarkGroups,
  findDuplicateLoginGroups,
  generatePassphrase,
  generatePassword,
  mergeBookmarks,
  mergeLogins,
  normalizeOrigin,
  type Bookmark,
  type DecryptedVault,
  type DeviceInfo,
  type LoginItem,
  type LoginMergeStrategy,
  type SecureNote,
  type VaultKeyMetadata,
} from '@syncvault/core';
import {
  createNewVault,
  decryptJson,
  encryptJson,
  generateEphemeralPairingKeyPair,
  generateTotpCode,
  lockVaultKeys,
  unlockVaultWithPassword,
  type UnlockedVaultKeys,
} from '@syncvault/crypto-web';
import {
  createEncryptedBackup,
  exportBookmarksToNetscapeHtml,
  exportLoginsToCsv,
  parseNetscapeBookmarksHtml,
  parsePasswordsCsv,
  restoreEncryptedBackup,
  type EncryptedBackupFile,
} from '@syncvault/import-export';
import { createSampleDevices, createSampleVault } from './sample-data';
import { QrMatrix } from './components/QrMatrix';

type NavView =
  | 'vault'
  | 'notes'
  | 'bookmarks'
  | 'merge'
  | 'health'
  | 'generator'
  | 'import-export'
  | 'devices'
  | 'trash'
  | 'settings';

const STORAGE_META_KEY = 'syncvault_meta_v1';
const STORAGE_VAULT_KEY = 'syncvault_enc_vault_v1';

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  );
  const [keys, setKeys] = useState<UnlockedVaultKeys | null>(null);
  const [meta, setMeta] = useState<VaultKeyMetadata | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_META_KEY);
      return raw ? (JSON.parse(raw) as VaultKeyMetadata) : null;
    } catch {
      return null;
    }
  });
  const [vault, setVault] = useState<DecryptedVault | null>(null);
  const [devices, setDevices] = useState<DeviceInfo[]>(() => createSampleDevices());
  const [recoveryKeyDisplay, setRecoveryKeyDisplay] = useState<string | null>(null);

  // Unlock / setup state
  const [authPassword, setAuthPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Navigation & UI
  const [view, setView] = useState<NavView>('vault');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedLoginId, setSelectedLoginId] = useState<string | null>(null);
  const [revealedPasswordId, setRevealedPasswordId] = useState<string | null>(null);
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [clipboardClearSec, setClipboardClearSec] = useState(30);
  const [autoLockMin, setAutoLockMin] = useState(15);

  // Modal state for Add/Edit Login
  const [editingLogin, setEditingLogin] = useState<Partial<LoginItem> | null>(null);
  const [editingBookmark, setEditingBookmark] = useState<Partial<Bookmark> | null>(null);
  const [editingNote, setEditingNote] = useState<Partial<SecureNote> | null>(null);

  // Merge strategy per group
  const [mergeStrategy, setMergeStrategy] = useState<LoginMergeStrategy>('keep-newest');

  // Generator state
  const [genMode, setGenMode] = useState<'password' | 'passphrase'>('password');
  const [genLength, setGenLength] = useState(20);
  const [genUpper, setGenUpper] = useState(true);
  const [genLower, setGenLower] = useState(true);
  const [genDigits, setGenDigits] = useState(true);
  const [genSymbols, setGenSymbols] = useState(true);
  const [genNoAmb, setGenNoAmb] = useState(true);
  const [genWords, setGenWords] = useState(5);
  const [genValue, setGenValue] = useState(() =>
    generatePassword({
      length: 20,
      uppercase: true,
      lowercase: true,
      digits: true,
      symbols: true,
      excludeAmbiguous: true,
    }),
  );

  // Live TOTP
  const [totpState, setTotpState] = useState<{ code: string; remaining: number; period: number } | null>(null);

  // QR pairing session
  const [pairingUri, setPairingUri] = useState<string | null>(null);
  const [pairingExpiresAt, setPairingExpiresAt] = useState<number | null>(null);
  const [pairingCountdown, setPairingCountdown] = useState(0);

  // Import/export feedback
  const [importSummary, setImportSummary] = useState<string | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Keyboard shortcut: `/` or Cmd+K focuses search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!vault) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [vault]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2800);
  };

  const copySecret = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(
        clipboardClearSec > 0
          ? `${label} copied (auto-clears in ${clipboardClearSec}s)`
          : `${label} copied`,
      );
      if (clipboardClearSec > 0) {
        setTimeout(() => {
          navigator.clipboard?.writeText('').catch(() => {});
        }, clipboardClearSec * 1000);
      }
    } catch {
      showToast('Clipboard unavailable in this browser context');
    }
  };

  // Persist encrypted vault to localStorage envelope (ciphertext only, zero plaintext!)
  const persistVault = async (nextVault: DecryptedVault, activeKeys: UnlockedVaultKeys) => {
    const env = await encryptJson(activeKeys.itemKey, nextVault, activeKeys.keyId, {
      v: 1,
      purpose: 'local-vault-snapshot',
      recordId: nextVault.vaultId,
      version: 1,
    });
    localStorage.setItem(STORAGE_VAULT_KEY, JSON.stringify(env));
  };

  const updateVault = (updater: (prev: DecryptedVault) => DecryptedVault) => {
    setVault((prev) => {
      if (!prev) return prev;
      const next = updater(prev);
      if (keys) {
        void persistVault(next, keys);
      }
      return next;
    });
  };

  const handleCreateOrDemoVault = async (useSampleData: boolean) => {
    const pw = useSampleData ? authPassword.trim() || 'SyncVault-Demo-2026!' : authPassword;
    if (pw.length < 8) {
      setAuthError('Choose a master password of at least 8 characters.');
      return;
    }
    setAuthBusy(true);
    setAuthError('');
    try {
      const created = await createNewVault(pw, { kdfIterations: 100_000 });
      const initialVault: DecryptedVault = useSampleData
        ? createSampleVault(created.keys.vaultId)
        : { vaultId: created.keys.vaultId, logins: [], notes: [], bookmarks: [], folders: [] };

      localStorage.setItem(STORAGE_META_KEY, JSON.stringify(created.metadata));
      await persistVault(initialVault, created.keys);
      setMeta(created.metadata);
      setKeys(created.keys);
      setVault(initialVault);
      setRecoveryKeyDisplay(created.recoveryKey);
      setSelectedLoginId(initialVault.logins[0]?.id ?? null);
      setAuthPassword('');
      showToast(
        useSampleData
          ? 'Encrypted sample vault created locally'
          : 'New encrypted vault created locally',
      );
    } catch {
      setAuthError('Failed to initialize encrypted vault.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meta) return;
    setAuthBusy(true);
    setAuthError('');
    try {
      const unlocked = await unlockVaultWithPassword(authPassword, meta);
      const rawEnc = localStorage.getItem(STORAGE_VAULT_KEY);
      if (!rawEnc) throw new Error('Missing vault blob');
      const loaded = await decryptJson<DecryptedVault>(unlocked.itemKey, JSON.parse(rawEnc), {
        v: 1,
        purpose: 'local-vault-snapshot',
        recordId: meta.vaultId,
        version: 1,
      });
      setKeys(unlocked);
      setVault(loaded);
      setSelectedLoginId(loaded.logins.find((l) => !l.deletedAt)?.id ?? null);
      setAuthPassword('');
      showToast('Vault unlocked locally');
    } catch {
      setAuthError('Incorrect master password or corrupted local envelope.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLock = () => {
    lockVaultKeys(keys);
    setKeys(null);
    setVault(null);
    setRevealedPasswordId(null);
    setSelectedLoginId(null);
    setRecoveryKeyDisplay(null);
    setPairingUri(null);
    showToast('Vault locked & keys cleared from memory');
  };

  // Derived collections
  const activeLogins = useMemo(
    () => (vault?.logins ?? []).filter((l) => !l.deletedAt),
    [vault],
  );
  const trashedLogins = useMemo(
    () => (vault?.logins ?? []).filter((l) => Boolean(l.deletedAt)),
    [vault],
  );
  const activeBookmarks = useMemo(
    () => (vault?.bookmarks ?? []).filter((b) => !b.deletedAt),
    [vault],
  );
  const trashedBookmarks = useMemo(
    () => (vault?.bookmarks ?? []).filter((b) => Boolean(b.deletedAt)),
    [vault],
  );
  const activeNotes = useMemo(
    () => (vault?.notes ?? []).filter((n) => !n.deletedAt),
    [vault],
  );

  const dupLoginGroups = useMemo(() => findDuplicateLoginGroups(activeLogins), [activeLogins]);
  const dupBookmarkGroups = useMemo(
    () => findDuplicateBookmarkGroups(activeBookmarks),
    [activeBookmarks],
  );
  const health = useMemo(() => analyzeVaultHealth(activeLogins), [activeLogins]);

  const filteredLogins = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeLogins
      .filter((l) => (!showFavoritesOnly ? true : l.favorite))
      .filter((l) =>
        !q
          ? true
          : l.title.toLowerCase().includes(q) ||
            l.username.toLowerCase().includes(q) ||
            l.url.toLowerCase().includes(q) ||
            l.tags.some((t) => t.toLowerCase().includes(q)),
      )
      .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.title.localeCompare(b.title));
  }, [activeLogins, search, showFavoritesOnly]);

  const selectedLogin = useMemo(
    () => activeLogins.find((l) => l.id === selectedLoginId) ?? filteredLogins[0] ?? null,
    [activeLogins, selectedLoginId, filteredLogins],
  );

  // Live TOTP updater for selected login
  useEffect(() => {
    if (!selectedLogin?.totp) {
      setTotpState(null);
      return;
    }
    let cancelled = false;
    const tick = async () => {
      try {
        const res = await generateTotpCode(selectedLogin.totp!);
        if (!cancelled) {
          setTotpState({ code: res.code, remaining: res.secondsRemaining, period: res.period });
        }
      } catch {
        if (!cancelled) setTotpState(null);
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [selectedLogin?.id, selectedLogin?.totp?.secret]);

  // QR pairing countdown
  useEffect(() => {
    if (!pairingExpiresAt) return;
    const tick = () => {
      const left = Math.max(0, Math.ceil((pairingExpiresAt - Date.now()) / 1000));
      setPairingCountdown(left);
      if (left === 0) {
        setPairingUri(null);
        setPairingExpiresAt(null);
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [pairingExpiresAt]);

  const regenerateValue = () => {
    if (genMode === 'password') {
      setGenValue(
        generatePassword({
          length: genLength,
          uppercase: genUpper,
          lowercase: genLower,
          digits: genDigits,
          symbols: genSymbols,
          excludeAmbiguous: genNoAmb,
        }),
      );
    } else {
      setGenValue(
        generatePassphrase({
          words: genWords,
          separator: '-',
          capitalize: true,
          includeNumber: true,
        }),
      );
    }
  };

  const handleSaveLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLogin) return;
    const now = new Date().toISOString();
    const url = editingLogin.url?.trim() ?? '';
    const title = editingLogin.title?.trim() || 'Untitled Login';
    const password = editingLogin.password ?? '';

    updateVault((prev) => {
      const existing = editingLogin.id
        ? prev.logins.find((l) => l.id === editingLogin.id)
        : undefined;
      if (existing) {
        const pwChanged = existing.password !== password;
        const history = pwChanged
          ? [
              { password: existing.password, changedAt: existing.passwordChangedAt, source: 'edit' as const },
              ...existing.passwordHistory,
            ].slice(0, 20)
          : existing.passwordHistory;

        const updated: LoginItem = {
          ...existing,
          title,
          url,
          origin: normalizeOrigin(url),
          username: editingLogin.username?.trim() ?? '',
          password,
          notes: editingLogin.notes ?? '',
          favorite: Boolean(editingLogin.favorite),
          tags: editingLogin.tags ?? existing.tags,
          totp: editingLogin.totp ?? existing.totp,
          passwordHistory: history,
          passwordChangedAt: pwChanged ? now : existing.passwordChangedAt,
          updatedAt: now,
          version: existing.version + 1,
        };
        return { ...prev, logins: prev.logins.map((l) => (l.id === existing.id ? updated : l)) };
      }

      const created: LoginItem = {
        id: crypto.randomUUID(),
        type: 'login',
        title,
        url,
        origin: normalizeOrigin(url),
        username: editingLogin.username?.trim() ?? '',
        password,
        notes: editingLogin.notes ?? '',
        folderId: null,
        tags: editingLogin.tags ?? [],
        favorite: Boolean(editingLogin.favorite),
        createdAt: now,
        updatedAt: now,
        passwordChangedAt: now,
        lastUsedAt: null,
        customFields: [],
        passwordHistory: [],
        totp: editingLogin.totp ?? null,
        version: 1,
        archived: false,
        deletedAt: null,
      };
      setSelectedLoginId(created.id);
      return { ...prev, logins: [created, ...prev.logins] };
    });

    setEditingLogin(null);
    showToast('Login saved & encrypted locally');
  };

  const handleMergeLoginGroup = (items: LoginItem[], strategy: LoginMergeStrategy) => {
    const res = mergeLogins(items, { strategy });
    const trashedSet = new Set(res.trashedIds);
    const now = new Date().toISOString();
    updateVault((prev) => ({
      ...prev,
      logins: prev.logins.map((l) => {
        if (l.id === res.merged.id) return res.merged;
        if (trashedSet.has(l.id)) return { ...l, deletedAt: now, updatedAt: now };
        return l;
      }),
    }));
    showToast(
      `Merged ${items.length} logins (${res.archivedPasswordCount} previous password(s) saved to history)`,
    );
  };

  const handleMergeBookmarkGroup = (items: Bookmark[]) => {
    const res = mergeBookmarks(items);
    const trashedSet = new Set(res.trashedIds);
    const now = new Date().toISOString();
    updateVault((prev) => ({
      ...prev,
      bookmarks: prev.bookmarks.map((b) => {
        if (b.id === res.merged.id) return res.merged;
        if (trashedSet.has(b.id)) return { ...b, deletedAt: now, updatedAt: now };
        return b;
      }),
    }));
    showToast(`Merged ${items.length} duplicate bookmarks`);
  };

  const handleStartPairing = async () => {
    const pair = await generateEphemeralPairingKeyPair();
    const nonceBytes = new Uint8Array(18);
    crypto.getRandomValues(nonceBytes);
    const nonce = btoa(String.fromCharCode(...nonceBytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const expiresAt = Date.now() + 120_000;
    const uri = buildPairingUri({
      version: 1,
      sessionId: crypto.randomUUID(),
      initiatorPublicKey: pair.publicKeyB64,
      nonce,
      expiresAt,
      deviceName: 'SyncVault Web Vault',
    });
    setPairingUri(uri);
    setPairingExpiresAt(expiresAt);
    showToast('Short-lived ECDH pairing session created (120s TTL)');
  };

  // --- LOCKED / ONBOARDING SCREEN ---
  if (!vault || !keys) {
    return (
      <main
        style={{
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          padding: 20,
          background: 'var(--sv-bg)',
        }}
      >
        <section className="sv-card" style={{ width: '100%', maxWidth: 440, padding: 28 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="sv-brand-mark">
                <ShieldCheck size={18} />
              </div>
              <div>
                <h1 style={{ margin: 0, fontSize: 20, letterSpacing: '-0.02em' }}>SyncVault</h1>
                <p style={{ margin: 0, fontSize: 12, color: 'var(--sv-text-subtle)' }}>
                  Local-first · Zero-knowledge E2EE
                </p>
              </div>
            </div>
            <button
              type="button"
              className="sv-btn sv-btn-icon"
              aria-label="Toggle color theme"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            >
              {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
            </button>
          </div>

          {meta ? (
            <form onSubmit={handleUnlock} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--sv-text-muted)' }}>
                Enter your master password to decrypt your vault locally in this browser.
              </p>
              <div>
                <label htmlFor="unlock-pw" style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
                  Master password
                </label>
                <input
                  id="unlock-pw"
                  type="password"
                  autoComplete="current-password"
                  className="sv-input"
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="Enter master password"
                  required
                />
              </div>
              {authError && (
                <div className="sv-badge sv-badge-danger" style={{ padding: '8px 10px', borderRadius: 8 }}>
                  {authError}
                </div>
              )}
              <button type="submit" className="sv-btn sv-btn-primary" disabled={authBusy}>
                <Lock size={15} /> {authBusy ? 'Decrypting...' : 'Unlock Vault'}
              </button>
              <button
                type="button"
                className="sv-btn"
                onClick={() => {
                  localStorage.removeItem(STORAGE_META_KEY);
                  localStorage.removeItem(STORAGE_VAULT_KEY);
                  setMeta(null);
                  setAuthError('');
                }}
              >
                Reset local vault &amp; start fresh
              </button>
            </form>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--sv-text-muted)' }}>
                Create a new AES-256-GCM encrypted vault. Your master password never leaves this
                device.
              </p>
              <div>
                <label htmlFor="new-pw" style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
                  Master password (optional for sample vault)
                </label>
                <input
                  id="new-pw"
                  type="password"
                  autoComplete="new-password"
                  className="sv-input"
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="At least 8 characters"
                />
              </div>
              {authError && (
                <div className="sv-badge sv-badge-danger" style={{ padding: '8px 10px', borderRadius: 8 }}>
                  {authError}
                </div>
              )}
              <button
                type="button"
                className="sv-btn sv-btn-primary"
                disabled={authBusy}
                onClick={() => void handleCreateOrDemoVault(false)}
              >
                <ShieldCheck size={15} /> {authBusy ? 'Creating...' : 'Create Encrypted Vault'}
              </button>
              <button
                type="button"
                className="sv-btn"
                disabled={authBusy}
                onClick={() => void handleCreateOrDemoVault(true)}
              >
                Try Sample Vault (with Merge &amp; Health data)
              </button>
            </div>
          )}

          <p style={{ margin: '18px 0 0', fontSize: 11, color: 'var(--sv-text-subtle)', lineHeight: 1.5 }}>
            Client-side cryptography powered by Web Crypto API (PBKDF2-SHA256 + HKDF + AES-256-GCM).
            No analytics, no tracking, no plaintext server storage.
          </p>
          <p style={{ margin: '10px 0 0', fontSize: 11, color: 'var(--sv-text-subtle)', textAlign: 'center' }}>
            Open Source · Developed by{' '}
            <a href="https://projuktilabs.tech/" target="_blank" rel="noreferrer" style={{ color: 'var(--sv-accent)', fontWeight: 600, textDecoration: 'none' }}>
              Projukti Labs
            </a>
          </p>
        </section>
      </main>
    );
  }

  const navItems: Array<{ id: NavView; label: string; icon: React.ReactNode; badge?: number; tone?: string }> = [
    { id: 'vault', label: 'Passwords', icon: <KeyRound size={16} />, badge: activeLogins.length },
    { id: 'notes', label: 'Secure Notes', icon: <FileText size={16} />, badge: activeNotes.length },
    { id: 'bookmarks', label: 'Bookmarks', icon: <BookmarkIcon size={16} />, badge: activeBookmarks.length },
    {
      id: 'merge',
      label: 'Merge & Dedupe',
      icon: <GitMerge size={16} />,
      badge: dupLoginGroups.length + dupBookmarkGroups.length,
      tone: 'warning',
    },
    { id: 'health', label: 'Vault Health', icon: <Activity size={16} />, badge: health.score },
    { id: 'generator', label: 'Generator', icon: <RefreshCw size={16} /> },
    { id: 'import-export', label: 'Import / Export', icon: <Upload size={16} /> },
    { id: 'devices', label: 'Devices & QR', icon: <Smartphone size={16} />, badge: devices.filter((d) => !d.revokedAt).length },
    { id: 'trash', label: 'Trash', icon: <Trash2 size={16} />, badge: trashedLogins.length + trashedBookmarks.length },
    { id: 'settings', label: 'Settings', icon: <Settings size={16} /> },
  ];

  const genStrength = estimatePasswordStrength(genValue);

  return (
    <div className="sv-shell">
      {/* Sidebar */}
      <aside className={`sv-sidebar ${mobileMenuOpen ? 'open' : ''}`} aria-label="Vault navigation">
        <div className="sv-brand">
          <div className="sv-brand-mark">
            <ShieldCheck size={17} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 15, letterSpacing: '-0.02em' }}>SyncVault</div>
            <div style={{ fontSize: 11, color: 'var(--sv-success)', fontWeight: 600 }}>Unlocked · Local</div>
          </div>
        </div>

        <nav className="sv-nav">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`sv-nav-btn ${view === item.id ? 'active' : ''}`}
              onClick={() => {
                setView(item.id);
                setMobileMenuOpen(false);
              }}
            >
              <span className="sv-nav-label">
                {item.icon}
                <span>{item.label}</span>
              </span>
              {typeof item.badge === 'number' && (
                <span
                  className={`sv-badge ${
                    item.tone === 'warning' && item.badge > 0
                      ? 'sv-badge-warning'
                      : 'sv-badge-neutral'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button type="button" className="sv-btn" onClick={handleLock}>
            <Lock size={14} /> Lock Vault
          </button>
          <div style={{ fontSize: 11, color: 'var(--sv-text-subtle)', textAlign: 'center' }}>
            Developed by{' '}
            <a href="https://projuktilabs.tech/" target="_blank" rel="noreferrer" style={{ color: 'var(--sv-accent)', fontWeight: 600, textDecoration: 'none' }}>
              Projukti Labs
            </a>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="sv-main">
        <header className="sv-topbar">
          <button
            type="button"
            className="sv-btn sv-btn-icon sv-mobile-menu-btn"
            aria-label="Open navigation menu"
            onClick={() => setMobileMenuOpen((v) => !v)}
          >
            <Menu size={16} />
          </button>
          <div className="sv-search-wrap">
            <Search size={15} className="sv-search-icon" />
            <input
              ref={searchRef}
              type="search"
              className="sv-input with-icon"
              aria-label="Search vault"
              placeholder="Search logins, URLs, tags… (/ or ⌘K)"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="sv-btn sv-btn-icon"
            aria-label="Toggle color theme"
            onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          >
            {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
          </button>
          <button
            type="button"
            className="sv-btn sv-btn-primary"
            onClick={() => {
              if (view === 'bookmarks') {
                setEditingBookmark({ title: '', url: '', description: '', tags: [] });
              } else if (view === 'notes') {
                setEditingNote({ title: '', body: '', tags: [] });
              } else {
                setEditingLogin({ title: '', url: '', username: '', password: '', notes: '', tags: [] });
              }
            }}
          >
            <Plus size={15} /> Add
          </button>
        </header>

        <main className="sv-content">
          {/* Recovery Key Banner */}
          {recoveryKeyDisplay && (
            <div
              className="sv-card"
              style={{
                borderColor: 'var(--sv-warning)',
                background: 'var(--sv-warning-soft)',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: 13 }}>Save your Emergency Recovery Key</div>
                <div className="mono" style={{ fontSize: 13, marginTop: 4, fontWeight: 600 }}>
                  {recoveryKeyDisplay}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="sv-btn"
                  onClick={() => void copySecret(recoveryKeyDisplay, 'Recovery key')}
                >
                  <Copy size={14} /> Copy
                </button>
                <button
                  type="button"
                  className="sv-btn sv-btn-primary"
                  onClick={() => setRecoveryKeyDisplay(null)}
                >
                  I saved it
                </button>
              </div>
            </div>
          )}

          {/* PASSWORDS VIEW */}
          {view === 'vault' && (
            <>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <h2 style={{ margin: 0, fontSize: 18, letterSpacing: '-0.02em' }}>Passwords</h2>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`sv-btn ${showFavoritesOnly ? 'sv-btn-primary' : ''}`}
                    onClick={() => setShowFavoritesOnly((v) => !v)}
                  >
                    <Star size={14} /> Favorites
                  </button>
                  {dupLoginGroups.length > 0 && (
                    <button type="button" className="sv-btn" onClick={() => setView('merge')}>
                      <GitMerge size={14} /> {dupLoginGroups.length} Duplicate group(s)
                    </button>
                  )}
                </div>
              </div>

              <div className="sv-split">
                <div className="sv-list" role="listbox" aria-label="Password items">
                  {filteredLogins.length === 0 ? (
                    <div className="sv-card" style={{ color: 'var(--sv-text-subtle)', fontSize: 13 }}>
                      No matching logins. Add one or import a browser CSV.
                    </div>
                  ) : (
                    filteredLogins.map((item) => {
                      const strength = estimatePasswordStrength(item.password);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={`sv-row ${selectedLogin?.id === item.id ? 'selected' : ''}`}
                          onClick={() => setSelectedLoginId(item.id)}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {item.title}
                              </span>
                              {item.favorite && <Star size={12} color="var(--sv-warning)" fill="var(--sv-warning)" />}
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--sv-text-subtle)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {item.username || item.origin || 'No username'}
                            </div>
                          </div>
                          <span
                            className={`sv-badge ${
                              strength.score <= 1
                                ? 'sv-badge-danger'
                                : strength.score === 2
                                  ? 'sv-badge-warning'
                                  : 'sv-badge-success'
                            }`}
                          >
                            {strength.score <= 1 ? 'Weak' : strength.score === 2 ? 'Fair' : 'Strong'}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>

                {selectedLogin ? (
                  <article className="sv-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                      <div>
                        <h3 style={{ margin: 0, fontSize: 18 }}>{selectedLogin.title}</h3>
                        <a
                          href={selectedLogin.url || undefined}
                          target="_blank"
                          rel="noreferrer"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 12,
                            color: 'var(--sv-accent)',
                            textDecoration: 'none',
                            marginTop: 2,
                          }}
                        >
                          {selectedLogin.url || selectedLogin.origin} <ExternalLink size={12} />
                        </a>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="sv-btn"
                          onClick={() => setEditingLogin(selectedLogin)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="sv-btn sv-btn-danger sv-btn-icon"
                          aria-label="Move login to trash"
                          onClick={() => {
                            const now = new Date().toISOString();
                            updateVault((prev) => ({
                              ...prev,
                              logins: prev.logins.map((l) =>
                                l.id === selectedLogin.id ? { ...l, deletedAt: now, updatedAt: now } : l,
                              ),
                            }));
                            setSelectedLoginId(null);
                            showToast('Moved login to recoverable Trash');
                          }}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gap: 10 }}>
                      <div style={{ padding: 12, borderRadius: 8, background: 'var(--sv-surface-muted)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 11, color: 'var(--sv-text-subtle)', fontWeight: 600 }}>USERNAME</div>
                          <div style={{ fontWeight: 500, wordBreak: 'break-all' }}>{selectedLogin.username || '—'}</div>
                        </div>
                        <button
                          type="button"
                          className="sv-btn sv-btn-icon"
                          aria-label="Copy username"
                          onClick={() => void copySecret(selectedLogin.username, 'Username')}
                        >
                          <Copy size={14} />
                        </button>
                      </div>

                      <div style={{ padding: 12, borderRadius: 8, background: 'var(--sv-surface-muted)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 11, color: 'var(--sv-text-subtle)', fontWeight: 600 }}>PASSWORD</div>
                          <div className="mono" style={{ fontWeight: 600, wordBreak: 'break-all' }}>
                            {revealedPasswordId === selectedLogin.id
                              ? selectedLogin.password
                              : '••••••••••••••••'}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="sv-btn sv-btn-icon"
                            aria-label={revealedPasswordId === selectedLogin.id ? 'Hide password' : 'Reveal password'}
                            onClick={() =>
                              setRevealedPasswordId((curr) =>
                                curr === selectedLogin.id ? null : selectedLogin.id,
                              )
                            }
                          >
                            {revealedPasswordId === selectedLogin.id ? <EyeOff size={14} /> : <Eye size={14} />}
                          </button>
                          <button
                            type="button"
                            className="sv-btn sv-btn-icon"
                            aria-label="Copy password"
                            onClick={() => void copySecret(selectedLogin.password, 'Password')}
                          >
                            <Copy size={14} />
                          </button>
                        </div>
                      </div>

                      {selectedLogin.totp && totpState && (
                        <div style={{ padding: 12, borderRadius: 8, background: 'var(--sv-accent-soft)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <div>
                            <div style={{ fontSize: 11, color: 'var(--sv-accent)', fontWeight: 700 }}>
                              2FA TOTP CODE ({totpState.remaining}s left)
                            </div>
                            <div className="mono" style={{ fontSize: 20, fontWeight: 700, letterSpacing: '0.14em', color: 'var(--sv-accent)' }}>
                              {totpState.code.slice(0, 3)} {totpState.code.slice(3)}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="sv-btn"
                            onClick={() => void copySecret(totpState.code, 'TOTP code')}
                          >
                            <Copy size={14} /> Copy
                          </button>
                        </div>
                      )}

                      {selectedLogin.notes && (
                        <div>
                          <div style={{ fontSize: 11, color: 'var(--sv-text-subtle)', fontWeight: 600, marginBottom: 4 }}>
                            NOTES
                          </div>
                          <div style={{ fontSize: 13, whiteSpace: 'pre-wrap', color: 'var(--sv-text-muted)' }}>
                            {selectedLogin.notes}
                          </div>
                        </div>
                      )}

                      {selectedLogin.tags.length > 0 && (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {selectedLogin.tags.map((t) => (
                            <span key={t} className="sv-badge sv-badge-accent">
                              #{t}
                            </span>
                          ))}
                        </div>
                      )}

                      {selectedLogin.passwordHistory.length > 0 && (
                        <div style={{ borderTop: '1px solid var(--sv-border)', paddingTop: 12 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, marginBottom: 8 }}>
                            <History size={14} /> Password History ({selectedLogin.passwordHistory.length})
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            {selectedLogin.passwordHistory.map((h, i) => (
                              <div
                                key={`${h.changedAt}-${i}`}
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  fontSize: 12,
                                  padding: '6px 10px',
                                  borderRadius: 6,
                                  background: 'var(--sv-surface-muted)',
                                }}
                              >
                                <span>
                                  {new Date(h.changedAt).toLocaleDateString()} ·{' '}
                                  <span className="sv-badge sv-badge-neutral">{h.source ?? 'edit'}</span>
                                </span>
                                <button
                                  type="button"
                                  className="sv-btn"
                                  style={{ padding: '4px 8px', fontSize: 11 }}
                                  onClick={() => void copySecret(h.password, 'Historical password')}
                                >
                                  Copy old
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </article>
                ) : null}
              </div>
            </>
          )}

          {/* MERGE & DEDUPE WIZARD */}
          {view === 'merge' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 18 }}>Merge Passwords &amp; Deduplication</h2>
                  <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--sv-text-muted)' }}>
                    Combine duplicate logins safely. Superseded passwords are archived in encrypted
                    Password History and duplicates move to recoverable Trash.
                  </p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <label htmlFor="merge-strategy" style={{ fontSize: 12, fontWeight: 600 }}>
                    Strategy:
                  </label>
                  <select
                    id="merge-strategy"
                    className="sv-input"
                    style={{ width: 'auto' }}
                    value={mergeStrategy}
                    onChange={(e) => setMergeStrategy(e.target.value as LoginMergeStrategy)}
                  >
                    <option value="keep-newest">Keep newest</option>
                    <option value="keep-stronger">Keep stronger password</option>
                    <option value="auto">Auto-merge</option>
                  </select>
                </div>
              </div>

              {dupLoginGroups.length === 0 ? (
                <div className="sv-card" style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--sv-success)' }}>
                  <Check size={18} /> No duplicate logins detected in your vault.
                </div>
              ) : (
                dupLoginGroups.map((group) => (
                  <section key={group.id} className="sv-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 15 }}>{group.label}</div>
                        <span className="sv-badge sv-badge-warning">
                          {group.items.length} duplicates · {group.matchType}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="sv-btn sv-btn-primary"
                        onClick={() => handleMergeLoginGroup(group.items, mergeStrategy)}
                      >
                        <GitMerge size={14} /> Merge Group ({mergeStrategy})
                      </button>
                    </div>
                    <div className="sv-merge-grid">
                      {group.items.map((item) => {
                        const s = estimatePasswordStrength(item.password);
                        return (
                          <div
                            key={item.id}
                            style={{
                              border: '1px solid var(--sv-border)',
                              borderRadius: 8,
                              padding: 12,
                              background: 'var(--sv-surface-muted)',
                              fontSize: 12,
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 4,
                            }}
                          >
                            <div style={{ fontWeight: 700, fontSize: 13 }}>{item.title}</div>
                            <div>URL: {item.url}</div>
                            <div>User: {item.username}</div>
                            <div>
                              Strength:{' '}
                              <span className={s.score >= 3 ? 'sv-badge sv-badge-success' : 'sv-badge sv-badge-warning'}>
                                {s.label} ({s.entropyBits}b)
                              </span>
                            </div>
                            <div>Updated: {new Date(item.updatedAt).toLocaleDateString()}</div>
                            <div>Tags: {item.tags.join(', ') || 'none'}</div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))
              )}

              <h3 style={{ margin: '8px 0 0', fontSize: 16 }}>Duplicate Bookmarks</h3>
              {dupBookmarkGroups.length === 0 ? (
                <div className="sv-card" style={{ color: 'var(--sv-success)', fontSize: 13 }}>
                  No duplicate bookmarks detected.
                </div>
              ) : (
                dupBookmarkGroups.map((g) => (
                  <section key={g.id} className="sv-card" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, wordBreak: 'break-all' }}>{g.canonicalUrl}</div>
                      <div style={{ fontSize: 12, color: 'var(--sv-text-subtle)' }}>
                        {g.items.length} matching entries (tracking params stripped)
                      </div>
                    </div>
                    <button
                      type="button"
                      className="sv-btn sv-btn-primary"
                      onClick={() => handleMergeBookmarkGroup(g.items)}
                    >
                      <GitMerge size={14} /> Merge Bookmarks
                    </button>
                  </section>
                ))
              )}
            </div>
          )}

          {/* VAULT HEALTH AUDIT */}
          {view === 'health' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="sv-card" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 18 }}>Vault Health Score</h2>
                  <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--sv-text-muted)' }}>
                    Computed 100% locally. No password or hash is ever transmitted.
                  </p>
                </div>
                <div
                  style={{
                    fontSize: 36,
                    fontWeight: 800,
                    letterSpacing: '-0.03em',
                    color:
                      health.score >= 80
                        ? 'var(--sv-success)'
                        : health.score >= 55
                          ? 'var(--sv-warning)'
                          : 'var(--sv-danger)',
                  }}
                >
                  {health.score}/100
                </div>
              </div>

              <div className="sv-stats-grid">
                <div className="sv-card">
                  <div style={{ fontSize: 12, color: 'var(--sv-text-subtle)' }}>Weak Passwords</div>
                  <div style={{ fontSize: 26, fontWeight: 700, color: 'var(--sv-danger)' }}>{health.weakLogins.length}</div>
                </div>
                <div className="sv-card">
                  <div style={{ fontSize: 12, color: 'var(--sv-text-subtle)' }}>Reused Passwords</div>
                  <div style={{ fontSize: 26, fontWeight: 700, color: 'var(--sv-warning)' }}>{health.reusedGroups.length}</div>
                </div>
                <div className="sv-card">
                  <div style={{ fontSize: 12, color: 'var(--sv-text-subtle)' }}>Duplicate / Mergeable</div>
                  <div style={{ fontSize: 26, fontWeight: 700, color: 'var(--sv-warning)' }}>{health.duplicateGroups.length}</div>
                </div>
                <div className="sv-card">
                  <div style={{ fontSize: 12, color: 'var(--sv-text-subtle)' }}>Insecure HTTP</div>
                  <div style={{ fontSize: 26, fontWeight: 700, color: 'var(--sv-danger)' }}>{health.insecureHttpLogins.length}</div>
                </div>
                <div className="sv-card">
                  <div style={{ fontSize: 12, color: 'var(--sv-text-subtle)' }}>Old (&gt;180 days)</div>
                  <div style={{ fontSize: 26, fontWeight: 700 }}>{health.oldLogins.length}</div>
                </div>
                <div className="sv-card">
                  <div style={{ fontSize: 12, color: 'var(--sv-text-subtle)' }}>Missing 2FA</div>
                  <div style={{ fontSize: 26, fontWeight: 700 }}>{health.missingTotpLogins.length}</div>
                </div>
              </div>

              {health.weakLogins.length > 0 && (
                <section className="sv-card">
                  <h3 style={{ margin: '0 0 10px', fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <ShieldAlert size={16} color="var(--sv-danger)" /> Weak logins to strengthen
                  </h3>
                  <div className="sv-list">
                    {health.weakLogins.map((l) => (
                      <div key={l.id} className="sv-row" style={{ cursor: 'default' }}>
                        <div>
                          <div style={{ fontWeight: 600 }}>{l.title}</div>
                          <div style={{ fontSize: 12, color: 'var(--sv-text-subtle)' }}>{l.username}</div>
                        </div>
                        <button
                          type="button"
                          className="sv-btn"
                          onClick={() => {
                            setView('vault');
                            setSelectedLoginId(l.id);
                            setEditingLogin(l);
                          }}
                        >
                          Fix password
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {/* BOOKMARKS */}
          {view === 'bookmarks' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 18 }}>Bookmarks</h2>
                {dupBookmarkGroups.length > 0 && (
                  <button type="button" className="sv-btn" onClick={() => setView('merge')}>
                    <GitMerge size={14} /> {dupBookmarkGroups.length} duplicate(s)
                  </button>
                )}
              </div>
              <div className="sv-list">
                {activeBookmarks.map((b) => (
                  <div key={b.id} className="sv-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                    <div style={{ minWidth: 0 }}>
                      <a
                        href={b.url}
                        target="_blank"
                        rel="noreferrer"
                        style={{ fontWeight: 600, color: 'var(--sv-accent)', textDecoration: 'none' }}
                      >
                        {b.title}
                      </a>
                      <div style={{ fontSize: 12, color: 'var(--sv-text-subtle)', wordBreak: 'break-all' }}>{b.url}</div>
                      {b.description && <div style={{ fontSize: 12, marginTop: 4 }}>{b.description}</div>}
                    </div>
                    <button
                      type="button"
                      className="sv-btn sv-btn-danger sv-btn-icon"
                      aria-label={`Delete bookmark ${b.title}`}
                      onClick={() => {
                        const now = new Date().toISOString();
                        updateVault((prev) => ({
                          ...prev,
                          bookmarks: prev.bookmarks.map((x) =>
                            x.id === b.id ? { ...x, deletedAt: now } : x,
                          ),
                        }));
                        showToast('Bookmark moved to Trash');
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* SECURE NOTES */}
          {view === 'notes' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>Secure Notes</h2>
              {activeNotes.map((n) => (
                <article key={n.id} className="sv-card">
                  <div style={{ fontWeight: 700, marginBottom: 6 }}>{n.title}</div>
                  <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, color: 'var(--sv-text-muted)' }}>
                    {n.body}
                  </div>
                </article>
              ))}
            </div>
          )}

          {/* PASSWORD GENERATOR */}
          {view === 'generator' && (
            <section className="sv-card" style={{ maxWidth: 560, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>CSPRNG Password Generator</h2>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className={`sv-btn ${genMode === 'password' ? 'sv-btn-primary' : ''}`}
                  onClick={() => setGenMode('password')}
                >
                  Random Password
                </button>
                <button
                  type="button"
                  className={`sv-btn ${genMode === 'passphrase' ? 'sv-btn-primary' : ''}`}
                  onClick={() => setGenMode('passphrase')}
                >
                  Passphrase
                </button>
              </div>
              <div
                className="mono"
                style={{
                  background: 'var(--sv-surface-muted)',
                  padding: '14px 16px',
                  borderRadius: 10,
                  fontSize: 16,
                  wordBreak: 'break-all',
                  fontWeight: 600,
                }}
              >
                {genValue}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className={`sv-badge ${genStrength.score >= 3 ? 'sv-badge-success' : 'sv-badge-warning'}`}>
                  {genStrength.label} · {genStrength.entropyBits} bits
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="sv-btn" onClick={regenerateValue}>
                    <RefreshCw size={14} /> Regenerate
                  </button>
                  <button
                    type="button"
                    className="sv-btn sv-btn-primary"
                    onClick={() => void copySecret(genValue, 'Generated password')}
                  >
                    <Copy size={14} /> Copy
                  </button>
                </div>
              </div>
              {genMode === 'password' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <label style={{ fontSize: 13 }}>
                    Length: <strong>{genLength}</strong>
                    <input
                      type="range"
                      min={10}
                      max={64}
                      value={genLength}
                      onChange={(e) => setGenLength(Number(e.target.value))}
                      style={{ width: '100%' }}
                    />
                  </label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: 13 }}>
                    <label><input type="checkbox" checked={genUpper} onChange={(e) => setGenUpper(e.target.checked)} /> Uppercase</label>
                    <label><input type="checkbox" checked={genLower} onChange={(e) => setGenLower(e.target.checked)} /> Lowercase</label>
                    <label><input type="checkbox" checked={genDigits} onChange={(e) => setGenDigits(e.target.checked)} /> Digits</label>
                    <label><input type="checkbox" checked={genSymbols} onChange={(e) => setGenSymbols(e.target.checked)} /> Symbols</label>
                    <label><input type="checkbox" checked={genNoAmb} onChange={(e) => setGenNoAmb(e.target.checked)} /> Exclude ambiguous</label>
                  </div>
                </div>
              ) : (
                <label style={{ fontSize: 13 }}>
                  Words: <strong>{genWords}</strong>
                  <input
                    type="range"
                    min={4}
                    max={10}
                    value={genWords}
                    onChange={(e) => setGenWords(Number(e.target.value))}
                    style={{ width: '100%' }}
                  />
                </label>
              )}
            </section>
          )}

          {/* IMPORT / EXPORT */}
          {view === 'import-export' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
              <section className="sv-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <h3 style={{ margin: 0, fontSize: 15 }}>Import Passwords CSV</h3>
                <p style={{ margin: 0, fontSize: 12, color: 'var(--sv-text-muted)' }}>
                  Auto-detects Chrome, Brave, Firefox, Bitwarden, 1Password, and KeePass CSV. Parsed
                  locally — never uploaded.
                </p>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  aria-label="Import password CSV file"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const text = await file.text();
                    const res = parsePasswordsCsv(text);
                    updateVault((prev) => ({ ...prev, logins: [...res.items, ...prev.logins] }));
                    setImportSummary(
                      `Imported ${res.items.length} login(s) (detected ${res.format}). Check Merge & Dedupe to combine duplicates. Delete the plaintext CSV file afterwards.`,
                    );
                    showToast(`Imported ${res.items.length} logins`);
                  }}
                />
                {importSummary && (
                  <div className="sv-badge sv-badge-success" style={{ whiteSpace: 'normal', padding: '8px 10px', borderRadius: 8 }}>
                    {importSummary}
                  </div>
                )}
              </section>

              <section className="sv-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <h3 style={{ margin: 0, fontSize: 15 }}>Export Passwords &amp; Encrypted Backup</h3>
                <button
                  type="button"
                  className="sv-btn sv-btn-primary"
                  onClick={async () => {
                    const backup = await createEncryptedBackup(vault, keys);
                    downloadTextFile(
                      'syncvault-backup.syncvault.json',
                      JSON.stringify(backup, null, 2),
                      'application/json',
                    );
                    showToast('Encrypted .syncvault backup downloaded');
                  }}
                >
                  <Download size={14} /> Download Encrypted Backup
                </button>
                <button
                  type="button"
                  className="sv-btn sv-btn-danger"
                  onClick={() => {
                    downloadTextFile(
                      'syncvault-passwords-PLAINTEXT.csv',
                      exportLoginsToCsv(vault.logins),
                      'text/csv;charset=utf-8',
                    );
                    showToast('Plaintext CSV exported — delete securely after use');
                  }}
                >
                  <Download size={14} /> Export Plaintext CSV (Warning)
                </button>
                <label className="sv-btn" style={{ cursor: 'pointer' }}>
                  <Upload size={14} /> Restore Encrypted Backup
                  <input
                    type="file"
                    accept=".json"
                    hidden
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      try {
                        const parsed = JSON.parse(await file.text()) as EncryptedBackupFile;
                        const restored = await restoreEncryptedBackup(parsed, keys);
                        updateVault(() => restored);
                        showToast('Encrypted backup restored');
                      } catch {
                        showToast('Could not decrypt backup with current vault key');
                      }
                    }}
                  />
                </label>
              </section>

              <section className="sv-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <h3 style={{ margin: 0, fontSize: 15 }}>Bookmark HTML Import / Export</h3>
                <button
                  type="button"
                  className="sv-btn"
                  onClick={() => {
                    downloadTextFile(
                      'syncvault-bookmarks.html',
                      exportBookmarksToNetscapeHtml(vault.bookmarks, vault.folders),
                      'text/html;charset=utf-8',
                    );
                    showToast('Netscape Bookmark HTML exported');
                  }}
                >
                  <Download size={14} /> Export Netscape HTML
                </button>
                <input
                  type="file"
                  accept=".html,.htm,text/html"
                  aria-label="Import Netscape Bookmark HTML file"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const parsed = parseNetscapeBookmarksHtml(await file.text());
                    updateVault((prev) => ({
                      ...prev,
                      folders: [...prev.folders, ...parsed.folders],
                      bookmarks: [...prev.bookmarks, ...parsed.bookmarks],
                    }));
                    showToast(`Imported ${parsed.bookmarks.length} bookmarks`);
                  }}
                />
              </section>
            </div>
          )}

          {/* DEVICES & QR PAIRING */}
          {view === 'devices' && (
            <div className="sv-split">
              <section className="sv-card" style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center', textAlign: 'center' }}>
                <h2 style={{ margin: 0, fontSize: 18 }}>Pair a New Device</h2>
                <p style={{ margin: 0, fontSize: 12, color: 'var(--sv-text-muted)' }}>
                  Uses ephemeral ECDH P-256 keys and a 120s TTL. QR never contains your master
                  password or vault key.
                </p>
                {pairingUri ? (
                  <>
                    <QrMatrix value={pairingUri} />
                    <span className="sv-badge sv-badge-warning">Expires in {pairingCountdown}s</span>
                    <code className="mono" style={{ fontSize: 10, wordBreak: 'break-all', color: 'var(--sv-text-subtle)' }}>
                      {pairingUri}
                    </code>
                    <button type="button" className="sv-btn" onClick={() => { setPairingUri(null); setPairingExpiresAt(null); }}>
                      Cancel Session
                    </button>
                  </>
                ) : (
                  <button type="button" className="sv-btn sv-btn-primary" onClick={() => void handleStartPairing()}>
                    <QrCode size={15} /> Generate Pairing QR
                  </button>
                )}
              </section>

              <section className="sv-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <h2 style={{ margin: 0, fontSize: 18 }}>Connected Devices</h2>
                {devices.map((d) => (
                  <div key={d.id} className="sv-row" style={{ cursor: 'default' }}>
                    <div>
                      <div style={{ fontWeight: 600 }}>
                        {d.name}{' '}
                        {d.isCurrent && <span className="sv-badge sv-badge-accent">Current</span>}
                        {d.revokedAt && <span className="sv-badge sv-badge-danger">Revoked</span>}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--sv-text-subtle)' }}>
                        {d.platform} {d.browserVersion ? `· v${d.browserVersion}` : ''} · Last seen{' '}
                        {new Date(d.lastSeenAt).toLocaleTimeString()}
                      </div>
                    </div>
                    {!d.isCurrent && !d.revokedAt && (
                      <button
                        type="button"
                        className="sv-btn sv-btn-danger"
                        onClick={() => {
                          setDevices((prev) =>
                            prev.map((x) =>
                              x.id === d.id ? { ...x, revokedAt: new Date().toISOString() } : x,
                            ),
                          );
                          showToast(`Revoked device ${d.name}`);
                        }}
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                ))}
              </section>
            </div>
          )}

          {/* TRASH */}
          {view === 'trash' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>Trash (Recoverable)</h2>
              {trashedLogins.length === 0 && trashedBookmarks.length === 0 ? (
                <div className="sv-card" style={{ color: 'var(--sv-text-subtle)', fontSize: 13 }}>
                  Trash is empty.
                </div>
              ) : (
                <>
                  {trashedLogins.map((l) => (
                    <div key={l.id} className="sv-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div>
                        <div style={{ fontWeight: 600 }}>{l.title}</div>
                        <div style={{ fontSize: 12, color: 'var(--sv-text-subtle)' }}>Login · {l.username}</div>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="sv-btn"
                          onClick={() =>
                            updateVault((prev) => ({
                              ...prev,
                              logins: prev.logins.map((x) =>
                                x.id === l.id ? { ...x, deletedAt: null } : x,
                              ),
                            }))
                          }
                        >
                          <RotateCcw size={14} /> Restore
                        </button>
                        <button
                          type="button"
                          className="sv-btn sv-btn-danger"
                          onClick={() =>
                            updateVault((prev) => ({
                              ...prev,
                              logins: prev.logins.filter((x) => x.id !== l.id),
                            }))
                          }
                        >
                          Delete forever
                        </button>
                      </div>
                    </div>
                  ))}
                  {trashedBookmarks.map((b) => (
                    <div key={b.id} className="sv-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div>
                        <div style={{ fontWeight: 600 }}>{b.title}</div>
                        <div style={{ fontSize: 12, color: 'var(--sv-text-subtle)' }}>Bookmark · {b.url}</div>
                      </div>
                      <button
                        type="button"
                        className="sv-btn"
                        onClick={() =>
                          updateVault((prev) => ({
                            ...prev,
                            bookmarks: prev.bookmarks.map((x) =>
                              x.id === b.id ? { ...x, deletedAt: null } : x,
                            ),
                          }))
                        }
                      >
                        <RotateCcw size={14} /> Restore
                      </button>
                    </div>
                  ))}
                </>
              )}
            </div>
          )}

          {/* SETTINGS */}
          {view === 'settings' && (
            <section className="sv-card" style={{ maxWidth: 540, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>Settings</h2>
              <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13 }}>
                <span>Theme</span>
                <select className="sv-input" style={{ width: 'auto' }} value={theme} onChange={(e) => setTheme(e.target.value as 'light' | 'dark')}>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                </select>
              </label>
              <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13 }}>
                <span>Auto-lock timeout</span>
                <select className="sv-input" style={{ width: 'auto' }} value={autoLockMin} onChange={(e) => setAutoLockMin(Number(e.target.value))}>
                  <option value={1}>1 minute</option>
                  <option value={5}>5 minutes</option>
                  <option value={15}>15 minutes</option>
                  <option value={30}>30 minutes</option>
                </select>
              </label>
              <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13 }}>
                <span>Clipboard auto-clear</span>
                <select className="sv-input" style={{ width: 'auto' }} value={clipboardClearSec} onChange={(e) => setClipboardClearSec(Number(e.target.value))}>
                  <option value={15}>15 seconds</option>
                  <option value={30}>30 seconds</option>
                  <option value={60}>60 seconds</option>
                  <option value={0}>Disabled</option>
                </select>
              </label>
              <div style={{ fontSize: 12, color: 'var(--sv-text-subtle)', lineHeight: 1.5 }}>
                KDF: <span className="mono">{meta?.kdf.alg}</span> ({meta?.kdf.iterations.toLocaleString()} iterations).
                Cipher: <span className="mono">AES-256-GCM</span>.
                Note: OS clipboard managers may retain copied secrets even after auto-clear.
              </div>
            </section>
          )}
        </main>
      </div>

      {/* Add / Edit Login Modal */}
      {editingLogin && (
        <div className="sv-modal-backdrop" role="dialog" aria-modal="true" aria-label="Edit login">
          <form className="sv-modal" onSubmit={handleSaveLogin}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>{editingLogin.id ? 'Edit Login' : 'Add Login'}</h3>
              <button type="button" className="sv-btn sv-btn-icon" aria-label="Close modal" onClick={() => setEditingLogin(null)}>
                <X size={16} />
              </button>
            </div>
            <input
              className="sv-input"
              placeholder="Title (e.g. GitHub)"
              value={editingLogin.title ?? ''}
              onChange={(e) => setEditingLogin((p) => ({ ...p, title: e.target.value }))}
              required
            />
            <input
              className="sv-input"
              placeholder="https://example.com"
              value={editingLogin.url ?? ''}
              onChange={(e) => setEditingLogin((p) => ({ ...p, url: e.target.value }))}
            />
            <input
              className="sv-input"
              placeholder="Username or email"
              value={editingLogin.username ?? ''}
              onChange={(e) => setEditingLogin((p) => ({ ...p, username: e.target.value }))}
            />
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="sv-input mono"
                placeholder="Password"
                value={editingLogin.password ?? ''}
                onChange={(e) => setEditingLogin((p) => ({ ...p, password: e.target.value }))}
                required
              />
              <button
                type="button"
                className="sv-btn"
                onClick={() =>
                  setEditingLogin((p) => ({
                    ...p,
                    password: generatePassword({
                      length: 20,
                      uppercase: true,
                      lowercase: true,
                      digits: true,
                      symbols: true,
                      excludeAmbiguous: true,
                    }),
                  }))
                }
              >
                Generate
              </button>
            </div>
            <textarea
              className="sv-input"
              rows={3}
              placeholder="Notes"
              value={editingLogin.notes ?? ''}
              onChange={(e) => setEditingLogin((p) => ({ ...p, notes: e.target.value }))}
            />
            <label style={{ fontSize: 13 }}>
              <input
                type="checkbox"
                checked={Boolean(editingLogin.favorite)}
                onChange={(e) => setEditingLogin((p) => ({ ...p, favorite: e.target.checked }))}
              />{' '}
              Mark as favorite
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="sv-btn" onClick={() => setEditingLogin(null)}>
                Cancel
              </button>
              <button type="submit" className="sv-btn sv-btn-primary">
                Save Encrypted
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Bookmark Modal */}
      {editingBookmark && (
        <div className="sv-modal-backdrop" role="dialog" aria-modal="true" aria-label="Add bookmark">
          <form
            className="sv-modal"
            onSubmit={(e) => {
              e.preventDefault();
              const now = new Date().toISOString();
              const url = editingBookmark.url?.trim() ?? '';
              const bm: Bookmark = {
                id: crypto.randomUUID(),
                type: 'bookmark',
                title: editingBookmark.title?.trim() || url,
                url,
                canonicalUrl: canonicalizeBookmarkUrl(url),
                description: editingBookmark.description ?? '',
                folderId: null,
                tags: [],
                favorite: false,
                order: vault.bookmarks.length,
                createdAt: now,
                updatedAt: now,
                version: 1,
                archived: false,
                deletedAt: null,
              };
              updateVault((prev) => ({ ...prev, bookmarks: [bm, ...prev.bookmarks] }));
              setEditingBookmark(null);
              showToast('Bookmark saved');
            }}
          >
            <h3 style={{ margin: 0 }}>Add Bookmark</h3>
            <input
              className="sv-input"
              placeholder="Title"
              value={editingBookmark.title ?? ''}
              onChange={(e) => setEditingBookmark((p) => ({ ...p, title: e.target.value }))}
              required
            />
            <input
              className="sv-input"
              placeholder="https://example.com"
              value={editingBookmark.url ?? ''}
              onChange={(e) => setEditingBookmark((p) => ({ ...p, url: e.target.value }))}
              required
            />
            <textarea
              className="sv-input"
              rows={2}
              placeholder="Description"
              value={editingBookmark.description ?? ''}
              onChange={(e) => setEditingBookmark((p) => ({ ...p, description: e.target.value }))}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="sv-btn" onClick={() => setEditingBookmark(null)}>Cancel</button>
              <button type="submit" className="sv-btn sv-btn-primary">Save</button>
            </div>
          </form>
        </div>
      )}

      {/* Add Secure Note Modal */}
      {editingNote && (
        <div className="sv-modal-backdrop" role="dialog" aria-modal="true" aria-label="Add secure note">
          <form
            className="sv-modal"
            onSubmit={(e) => {
              e.preventDefault();
              const now = new Date().toISOString();
              const note: SecureNote = {
                id: crypto.randomUUID(),
                type: 'note',
                title: editingNote.title?.trim() || 'Untitled Note',
                body: editingNote.body ?? '',
                folderId: null,
                tags: [],
                favorite: false,
                createdAt: now,
                updatedAt: now,
                version: 1,
                archived: false,
                deletedAt: null,
              };
              updateVault((prev) => ({ ...prev, notes: [note, ...prev.notes] }));
              setEditingNote(null);
              showToast('Secure note saved');
            }}
          >
            <h3 style={{ margin: 0 }}>Add Secure Note</h3>
            <input
              className="sv-input"
              placeholder="Note title"
              value={editingNote.title ?? ''}
              onChange={(e) => setEditingNote((p) => ({ ...p, title: e.target.value }))}
              required
            />
            <textarea
              className="sv-input"
              rows={4}
              placeholder="Encrypted note content"
              value={editingNote.body ?? ''}
              onChange={(e) => setEditingNote((p) => ({ ...p, body: e.target.value }))}
              required
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="sv-btn" onClick={() => setEditingNote(null)}>Cancel</button>
              <button type="submit" className="sv-btn sv-btn-primary">Save</button>
            </div>
          </form>
        </div>
      )}

      {toast && (
        <div className="sv-toast" role="status" aria-live="polite">
          <Check size={14} /> {toast}
        </div>
      )}
    </div>
  );
}
