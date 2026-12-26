import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity,
  ArrowLeft,
  Bookmark as BookmarkIcon,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  GitMerge,
  History,
  KeyRound,
  Lock,
  Moon,
  PanelRightOpen,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Star,
  Sun,
  Trash2,
  Upload,
  Wand2,
  Zap,
} from 'lucide-react';
import {
  analyzeVaultHealth,
  canonicalizeBookmarkUrl,
  estimatePasswordStrength,
  extractDomainLabel,
  findDuplicateBookmarkGroups,
  findDuplicateLoginGroups,
  generatePassphrase,
  generatePassword,
  mergeBookmarks,
  mergeLogins,
  normalizeOrigin,
  originsMatch,
  type Bookmark,
  type DecryptedVault,
  type LoginItem,
  type LoginMergeStrategy,
  type VaultKeyMetadata,
} from '@syncvault/core';
import {
  bytesToBase64Url,
  createNewVault,
  decryptJson,
  encryptJson,
  generateTotpCode,
  lockVaultKeys,
  parseOtpAuthUri,
  randomBytes,
  unlockVaultWithPassword,
  type UnlockedVaultKeys,
} from '@syncvault/crypto-web';
import {
  createEncryptedBackup,
  exportBookmarksToNetscapeHtml,
  exportLoginsToCsv,
  parsePasswordsCsv,
  restoreEncryptedBackup,
  type EncryptedBackupFile,
} from '@syncvault/import-export';
import {
  attachLoginWatcherToActiveTab,
  fillActiveTabLogin,
  getActiveTabInfo,
  importBrowserBookmarks,
  openBrowserPasswordExportPage,
  openSidePanelIfSupported,
  readLocalString,
  readSessionString,
  removeLocalKeys,
  removeSessionKeys,
  writeLocalString,
  writeSessionString,
} from './ext-storage';
import './popup.css';

const META_KEY = 'sv_ext_meta_v1';
const VAULT_KEY = 'sv_ext_vault_v1';
const THEME_KEY = 'sv_ext_theme_v1';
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

type Tab = 'vault' | 'merge' | 'marks' | 'gen' | 'more';

interface LoginDraft {
  id?: string;
  title: string;
  url: string;
  username: string;
  password: string;
  totpRaw: string;
  notes: string;
  favorite: boolean;
}

function emptyDraft(): LoginDraft {
  return { title: '', url: '', username: '', password: '', totpRaw: '', notes: '', favorite: false };
}

function downloadFile(name: string, content: string, type = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function parseTotpInput(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('otpauth://')) {
    return parseOtpAuthUri(trimmed);
  }
  const clean = trimmed.toUpperCase().replace(/\s+/g, '');
  if (clean.length < 8) return null;
  return { secret: clean, algorithm: 'SHA-1' as const, digits: 6 as const, period: 30 };
}

function PopupApp() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [loading, setLoading] = useState(true);
  const [meta, setMeta] = useState<VaultKeyMetadata | null>(null);
  const [keys, setKeys] = useState<UnlockedVaultKeys | null>(null);
  const [vault, setVault] = useState<DecryptedVault | null>(null);
  const [quickAccess, setQuickAccess] = useState(false);

  const [showPwSetup, setShowPwSetup] = useState(false);
  const [pwInput, setPwInput] = useState('');
  const [authErr, setAuthErr] = useState('');
  const [busy, setBusy] = useState(false);

  const [tab, setTab] = useState<Tab>('vault');
  const [search, setSearch] = useState('');
  const [bmSearch, setBmSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [revealPw, setRevealPw] = useState(false);
  const [draft, setDraft] = useState<LoginDraft | null>(null);
  const [mergeStrategy, setMergeStrategy] = useState<LoginMergeStrategy>('keep-newest');
  const [totp, setTotp] = useState<{ code: string; left: number; period: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [activeTabUrl, setActiveTabUrl] = useState('');
  const [pendingSaves, setPendingSaves] = useState<PendingSave[]>([]);
  const [showPasteImport, setShowPasteImport] = useState(false);
  const [pasteCsv, setPasteCsv] = useState('');
  const [showTrash, setShowTrash] = useState(false);

  // Generator state — auto-regenerates live on every option change
  const [genMode, setGenMode] = useState<'password' | 'passphrase'>('password');
  const [genLen, setGenLen] = useState(20);
  const [genUpper, setGenUpper] = useState(true);
  const [genDigits, setGenDigits] = useState(true);
  const [genSymbols, setGenSymbols] = useState(true);
  const [genWords, setGenWords] = useState(5);
  const [genSeed, setGenSeed] = useState(0);

  const genVal = useMemo(() => {
    void genSeed;
    return genMode === 'password'
      ? generatePassword({
          length: genLen,
          uppercase: genUpper,
          lowercase: true,
          digits: genDigits,
          symbols: genSymbols,
          excludeAmbiguous: true,
        })
      : generatePassphrase({
          words: genWords,
          separator: '-',
          capitalize: true,
          includeNumber: true,
        });
  }, [genMode, genLen, genUpper, genDigits, genSymbols, genWords, genSeed]);

  const genStrength = useMemo(() => estimatePasswordStrength(genVal), [genVal]);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((c) => (c === msg ? null : c)), 2400);
  };

  const saveVault = async (next: DecryptedVault, activeKeys: UnlockedVaultKeys) => {
    const env = await encryptJson(activeKeys.itemKey, next, activeKeys.keyId, {
      v: 1,
      purpose: 'ext-vault-snapshot',
      recordId: next.vaultId,
      version: 1,
    });
    await writeLocalString(VAULT_KEY, JSON.stringify(env));
  };

  const updateVault = (fn: (v: DecryptedVault) => DecryptedVault) => {
    setVault((prev) => {
      if (!prev) return prev;
      const next = fn(prev);
      if (keys) void saveVault(next, keys);
      return next;
    });
  };

  const openVaultWithPassword = async (
    password: string,
    vaultMeta: VaultKeyMetadata,
    rememberInSession: boolean,
  ): Promise<boolean> => {
    const unlocked = await unlockVaultWithPassword(password, vaultMeta);
    const raw = await readLocalString(VAULT_KEY);
    if (!raw) return false;
    const loaded = await decryptJson<DecryptedVault>(unlocked.itemKey, JSON.parse(raw), {
      v: 1,
      purpose: 'ext-vault-snapshot',
      recordId: vaultMeta.vaultId,
      version: 1,
    });
    if (rememberInSession) await writeSessionString(SESSION_UNLOCK_KEY, password);
    setKeys(unlocked);
    setVault(loaded);
    return true;
  };

  // Boot: auto-unlock if Quick Access or session password exists
  useEffect(() => {
    void (async () => {
      const savedTheme = await readLocalString(THEME_KEY);
      if (savedTheme === 'dark' || savedTheme === 'light') setTheme(savedTheme);

      const t = await getActiveTabInfo();
      if (t?.url) setActiveTabUrl(t.url);

      const rawPending = await readLocalString(PENDING_SAVES_KEY);
      if (rawPending) {
        try {
          const parsed = JSON.parse(rawPending);
          if (Array.isArray(parsed)) setPendingSaves(parsed as PendingSave[]);
        } catch {
          // ignore
        }
      }

      const rawMeta = await readLocalString(META_KEY);
      if (rawMeta) {
        try {
          const parsedMeta = JSON.parse(rawMeta) as VaultKeyMetadata;
          setMeta(parsedMeta);
          const quickPw = await readLocalString(QUICK_KEY_STORAGE);
          const sessionPw = await readSessionString(SESSION_UNLOCK_KEY);
          if (quickPw) {
            setQuickAccess(true);
            await openVaultWithPassword(quickPw, parsedMeta, false).catch(() => {});
          } else if (sessionPw) {
            await openVaultWithPassword(sessionPw, parsedMeta, false).catch(() => {});
          }
        } catch {
          setMeta(null);
        }
      }
      setLoading(false);
    })();
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (vault && activeTabUrl.startsWith('https://')) {
      void attachLoginWatcherToActiveTab();
    }
  }, [vault, activeTabUrl]);

  const toggleTheme = async () => {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    await writeLocalString(THEME_KEY, next);
  };

  const syncBookmarksFromBrowser = async (silent = false) => {
    const browserBms = await importBrowserBookmarks();
    if (browserBms.length === 0) {
      if (!silent) notify('No bookmarks found in browser');
      return 0;
    }
    let added = 0;
    updateVault((prev) => {
      const seen = new Set(
        prev.bookmarks.filter((b) => !b.deletedAt).map((b) => b.canonicalUrl || canonicalizeBookmarkUrl(b.url)),
      );
      const fresh: Bookmark[] = [];
      for (const b of browserBms) {
        if (!seen.has(b.canonicalUrl)) {
          seen.add(b.canonicalUrl);
          fresh.push(b);
        }
      }
      added = fresh.length;
      if (fresh.length === 0) return prev;
      return { ...prev, bookmarks: [...fresh, ...prev.bookmarks] };
    });
    if (!silent) notify(added > 0 ? `Synced ${added} new bookmark(s)` : 'Bookmarks already in sync');
    return added;
  };

  const handleCreateVault = async (mode: 'quick' | 'password') => {
    const password = mode === 'quick' ? `sv-quick-${bytesToBase64Url(randomBytes(24))}` : pwInput;
    if (mode === 'password' && password.length < 6) {
      setAuthErr('Use at least 6 characters');
      return;
    }
    setBusy(true);
    setAuthErr('');
    try {
      const created = await createNewVault(password, { kdfIterations: 100_000 });
      const browserBookmarks = await importBrowserBookmarks().catch(() => []);
      const seen = new Set<string>();
      const dedupedBms = browserBookmarks.filter((b) => {
        if (seen.has(b.canonicalUrl)) return false;
        seen.add(b.canonicalUrl);
        return true;
      });
      const initial: DecryptedVault = {
        vaultId: created.keys.vaultId,
        logins: [],
        notes: [],
        bookmarks: dedupedBms,
        folders: [],
      };
      await writeLocalString(META_KEY, JSON.stringify(created.metadata));
      await saveVault(initial, created.keys);
      if (mode === 'quick') {
        await writeLocalString(QUICK_KEY_STORAGE, password);
        setQuickAccess(true);
      } else {
        await removeLocalKeys([QUICK_KEY_STORAGE]);
        await writeSessionString(SESSION_UNLOCK_KEY, password);
        setQuickAccess(false);
      }
      setMeta(created.metadata);
      setKeys(created.keys);
      setVault(initial);
      setPwInput('');
      notify(dedupedBms.length > 0 ? `Ready · ${dedupedBms.length} bookmarks synced` : 'Vault ready');
    } catch {
      setAuthErr('Failed to initialize vault');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meta) return;
    setBusy(true);
    setAuthErr('');
    try {
      const ok = await openVaultWithPassword(pwInput, meta, true);
      if (!ok) throw new Error('Missing vault');
      setPwInput('');
      notify('Unlocked for this session');
    } catch {
      setAuthErr('Incorrect password');
    } finally {
      setBusy(false);
    }
  };

  const handleLockNow = async () => {
    await removeSessionKeys([SESSION_UNLOCK_KEY]);
    lockVaultKeys(keys);
    setKeys(null);
    setVault(null);
    setSelectedId(null);
    setDraft(null);
    setRevealPw(false);
  };

  const handleImportCsvText = (csvText: string) => {
    const res = parsePasswordsCsv(csvText);
    if (res.items.length === 0) {
      notify('No valid logins found in CSV');
      return;
    }
    updateVault((prev) => ({ ...prev, logins: [...res.items, ...prev.logins] }));
    setPasteCsv('');
    setShowPasteImport(false);
    notify(`Imported ${res.items.length} login(s) (${res.format})`);
  };

  const handleAcceptPending = async () => {
    if (pendingSaves.length === 0) return;
    const now = new Date().toISOString();
    updateVault((prev) => {
      const list = [...prev.logins];
      for (const p of pendingSaves) {
        const origin = normalizeOrigin(p.url);
        const idx = list.findIndex(
          (l) => !l.deletedAt && l.origin === origin && l.username.toLowerCase() === p.username.toLowerCase(),
        );
        if (idx >= 0) {
          const ex = list[idx]!;
          if (ex.password !== p.password) {
            list[idx] = {
              ...ex,
              password: p.password,
              passwordHistory: [
                { password: ex.password, changedAt: ex.passwordChangedAt, source: 'edit' as const },
                ...ex.passwordHistory,
              ].slice(0, 20),
              passwordChangedAt: now,
              updatedAt: now,
              version: ex.version + 1,
            };
          }
        } else {
          list.unshift({
            id: crypto.randomUUID(),
            type: 'login',
            title: p.title || extractDomainLabel(p.url) || 'Login',
            url: p.url,
            origin,
            username: p.username,
            password: p.password,
            notes: '',
            folderId: null,
            tags: ['auto-saved'],
            favorite: false,
            createdAt: now,
            updatedAt: now,
            passwordChangedAt: now,
            lastUsedAt: now,
            customFields: [],
            passwordHistory: [],
            totp: null,
            version: 1,
            archived: false,
            deletedAt: null,
          });
        }
      }
      return { ...prev, logins: list };
    });
    const n = pendingSaves.length;
    setPendingSaves([]);
    await removeLocalKeys([PENDING_SAVES_KEY]);
    notify(`Saved ${n} captured login(s)`);
  };

  const copyText = async (val: string, label: string) => {
    try {
      await navigator.clipboard.writeText(val);
      notify(`${label} copied`);
      setTimeout(() => navigator.clipboard?.writeText('').catch(() => {}), 30_000);
    } catch {
      notify('Clipboard unavailable');
    }
  };

  const activeLogins = useMemo(() => (vault?.logins ?? []).filter((l) => !l.deletedAt), [vault]);
  const trashedLogins = useMemo(() => (vault?.logins ?? []).filter((l) => Boolean(l.deletedAt)), [vault]);
  const activeBookmarks = useMemo(() => (vault?.bookmarks ?? []).filter((b) => !b.deletedAt), [vault]);
  const trashedBookmarks = useMemo(() => (vault?.bookmarks ?? []).filter((b) => Boolean(b.deletedAt)), [vault]);
  const dupLogins = useMemo(() => findDuplicateLoginGroups(activeLogins), [activeLogins]);
  const dupBookmarks = useMemo(() => findDuplicateBookmarkGroups(activeBookmarks), [activeBookmarks]);
  const health = useMemo(() => analyzeVaultHealth(activeLogins), [activeLogins]);
  const dupCount = dupLogins.length + dupBookmarks.length;

  const siteMatches = useMemo(() => {
    if (!activeTabUrl || !/^https?:/i.test(activeTabUrl)) return [];
    return activeLogins.filter((l) => originsMatch(l.url || l.origin, activeTabUrl, { allowSubdomains: true }));
  }, [activeLogins, activeTabUrl]);

  const filteredLogins = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeLogins
      .filter((l) => !q || l.title.toLowerCase().includes(q) || l.username.toLowerCase().includes(q) || l.url.toLowerCase().includes(q))
      .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.title.localeCompare(b.title));
  }, [activeLogins, search]);

  const filteredBookmarks = useMemo(() => {
    const q = bmSearch.trim().toLowerCase();
    return activeBookmarks.filter(
      (b) => !q || b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q) || b.tags.some((t) => t.toLowerCase().includes(q)),
    );
  }, [activeBookmarks, bmSearch]);

  const selected = useMemo(
    () => activeLogins.find((l) => l.id === selectedId) ?? null,
    [activeLogins, selectedId],
  );

  useEffect(() => {
    if (!selected?.totp) {
      setTotp(null);
      return;
    }
    let stop = false;
    const tick = async () => {
      try {
        const res = await generateTotpCode(selected.totp!);
        if (!stop) setTotp({ code: res.code, left: res.secondsRemaining, period: res.period });
      } catch {
        if (!stop) setTotp(null);
      }
    };
    void tick();
    const id = setInterval(() => void tick(), 1000);
    return () => { stop = true; clearInterval(id); };
  }, [selected?.id, selected?.totp?.secret]);

  if (loading) {
    return (
      <div className="sv-app" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ color: 'var(--text-3)', fontSize: 12 }}>Loading…</span>
      </div>
    );
  }

  // --- LOCKED / FIRST-RUN ---
  if (!vault || !keys) {
    return (
      <div className="sv-app">
        <header className="sv-header">
          <div className="sv-brand">
            <div className="sv-mark"><ShieldCheck size={15} /></div>
            <div>
              <div className="sv-brand-name">SyncVault</div>
              <div className="sv-brand-meta">Local-first Vault</div>
            </div>
          </div>
          <button type="button" className="sv-btn sv-btn-ghost sv-btn-icon" aria-label="Toggle theme" onClick={() => void toggleTheme()}>
            {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
          </button>
        </header>

        <main className="sv-onboard">
          <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <div className="sv-mark" style={{ width: 46, height: 46, borderRadius: 13 }}>
              {meta ? <Lock size={20} /> : <ShieldCheck size={22} />}
            </div>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, letterSpacing: '-0.03em' }}>
              {meta ? 'Unlock once' : 'Private, effortless sync'}
            </h1>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-2)', maxWidth: 270 }}>
              {meta
                ? 'Stay unlocked for your whole browser session.'
                : 'Auto-syncs browser bookmarks immediately. Master password is optional.'}
            </p>
          </div>

          {meta ? (
            <form onSubmit={handleUnlock} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <input
                type="password"
                className="sv-input"
                placeholder="Master password"
                value={pwInput}
                onChange={(e) => setPwInput(e.target.value)}
                required
                autoFocus
              />
              {authErr && <div className="sv-badge sv-badge-bad" style={{ justifyContent: 'center', padding: 6 }}>{authErr}</div>}
              <button type="submit" className="sv-btn sv-btn-primary" style={{ padding: '10px' }} disabled={busy}>
                <Lock size={14} /> {busy ? 'Unlocking…' : 'Unlock Vault'}
              </button>
              <button
                type="button"
                className="sv-btn sv-btn-ghost"
                onClick={async () => {
                  await removeLocalKeys([META_KEY, VAULT_KEY, QUICK_KEY_STORAGE]);
                  await removeSessionKeys([SESSION_UNLOCK_KEY]);
                  setMeta(null);
                  setAuthErr('');
                }}
              >
                Switch to No-Password Quick Access
              </button>
            </form>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                type="button"
                className="sv-btn sv-btn-primary"
                style={{ padding: '11px', fontSize: 13 }}
                disabled={busy}
                onClick={() => void handleCreateVault('quick')}
              >
                <Zap size={15} /> {busy ? 'Setting up…' : 'Start Instantly (No Password)'}
              </button>

              {!showPwSetup ? (
                <button type="button" className="sv-btn" onClick={() => setShowPwSetup(true)}>
                  <Lock size={13} /> Use Master Password (Optional)
                </button>
              ) : (
                <div className="sv-card">
                  <input
                    type="password"
                    className="sv-input"
                    placeholder="Choose password (min 6 chars)"
                    value={pwInput}
                    onChange={(e) => setPwInput(e.target.value)}
                    autoFocus
                  />
                  {authErr && <div className="sv-badge sv-badge-bad" style={{ justifyContent: 'center', padding: 5 }}>{authErr}</div>}
                  <button type="button" className="sv-btn sv-btn-accent" disabled={busy} onClick={() => void handleCreateVault('password')}>
                    Create Protected Vault
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="sv-credit" style={{ marginTop: 10 }}>
            Open Source · Developed by{' '}
            <a href="https://projuktilabs.tech/" target="_blank" rel="noreferrer">Projukti Labs</a>
          </div>
        </main>
        {toast && <div className="sv-toast"><Check size={12} /> {toast}</div>}
      </div>
    );
  }

  const handleSaveDraft = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    const now = new Date().toISOString();
    const url = draft.url.trim();
    const totpConfig = parseTotpInput(draft.totpRaw);

    updateVault((prev) => {
      if (draft.id) {
        return {
          ...prev,
          logins: prev.logins.map((l) => {
            if (l.id !== draft.id) return l;
            const pwChanged = l.password !== draft.password;
            const history = pwChanged
              ? [{ password: l.password, changedAt: l.passwordChangedAt, source: 'edit' as const }, ...l.passwordHistory].slice(0, 20)
              : l.passwordHistory;
            return {
              ...l,
              title: draft.title.trim() || extractDomainLabel(url) || 'Login',
              url,
              origin: normalizeOrigin(url),
              username: draft.username.trim(),
              password: draft.password,
              notes: draft.notes.trim(),
              favorite: draft.favorite,
              totp: totpConfig,
              passwordHistory: history,
              passwordChangedAt: pwChanged ? now : l.passwordChangedAt,
              updatedAt: now,
              version: l.version + 1,
            };
          }),
        };
      }
      const created: LoginItem = {
        id: crypto.randomUUID(),
        type: 'login',
        title: draft.title.trim() || extractDomainLabel(url) || 'Login',
        url,
        origin: normalizeOrigin(url),
        username: draft.username.trim(),
        password: draft.password,
        notes: draft.notes.trim(),
        folderId: null,
        tags: [],
        favorite: draft.favorite,
        createdAt: now,
        updatedAt: now,
        passwordChangedAt: now,
        lastUsedAt: null,
        customFields: [],
        passwordHistory: [],
        totp: totpConfig,
        version: 1,
        archived: false,
        deletedAt: null,
      };
      setSelectedId(created.id);
      return { ...prev, logins: [created, ...prev.logins] };
    });
    const wasEdit = Boolean(draft.id);
    setDraft(null);
    notify(wasEdit ? 'Login updated (old pw saved)' : 'Login saved');
  };

  return (
    <div className="sv-app">
      {/* HEADER */}
      <header className="sv-header">
        <div className="sv-brand">
          <div className="sv-mark"><ShieldCheck size={15} /></div>
          <div>
            <div className="sv-brand-name">SyncVault</div>
            <div className="sv-brand-meta">
              <span className="sv-dot-live" />
              {quickAccess ? 'Quick Access' : 'Unlocked'} · {activeLogins.length}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 2 }}>
          <button
            type="button"
            className="sv-btn sv-btn-ghost sv-btn-icon"
            aria-label="Open side panel"
            title="Open side panel"
            onClick={() => void openSidePanelIfSupported().then((ok) => !ok && notify('Use toolbar icon for popup'))}
          >
            <PanelRightOpen size={15} />
          </button>
          <button type="button" className="sv-btn sv-btn-ghost sv-btn-icon" aria-label="Toggle theme" onClick={() => void toggleTheme()}>
            {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
          </button>
          {!quickAccess && (
            <button type="button" className="sv-btn sv-btn-ghost sv-btn-icon" aria-label="Lock vault" title="Lock vault" onClick={() => void handleLockNow()}>
              <Lock size={15} />
            </button>
          )}
        </div>
      </header>

      {/* BODY */}
      <main className="sv-body">
        {/* --- VAULT TAB: ADD / EDIT FORM --- */}
        {tab === 'vault' && draft && (
          <form className="sv-card" onSubmit={handleSaveDraft}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 13.5 }}>{draft.id ? 'Edit Login' : 'New Login'}</strong>
              <button type="button" className="sv-btn sv-btn-ghost" onClick={() => setDraft(null)}>Cancel</button>
            </div>
            <input className="sv-input" placeholder="Title (e.g. GitHub)" value={draft.title} onChange={(e) => setDraft((p) => p && { ...p, title: e.target.value })} required />
            <input className="sv-input" placeholder="https://example.com" value={draft.url} onChange={(e) => setDraft((p) => p && { ...p, url: e.target.value })} />
            <input className="sv-input" placeholder="Username or email" value={draft.username} onChange={(e) => setDraft((p) => p && { ...p, username: e.target.value })} />
            <div style={{ display: 'flex', gap: 6 }}>
              <input className="sv-input mono" placeholder="Password" value={draft.password} onChange={(e) => setDraft((p) => p && { ...p, password: e.target.value })} required />
              <button
                type="button"
                className="sv-btn"
                title="Generate strong password"
                onClick={() =>
                  setDraft((p) => p && {
                    ...p,
                    password: generatePassword({ length: 20, uppercase: true, lowercase: true, digits: true, symbols: true, excludeAmbiguous: true }),
                  })
                }
              >
                <Wand2 size={13} />
              </button>
            </div>
            <input className="sv-input mono" placeholder="2FA TOTP secret or otpauth:// (optional)" value={draft.totpRaw} onChange={(e) => setDraft((p) => p && { ...p, totpRaw: e.target.value })} />
            <textarea className="sv-input" rows={2} placeholder="Notes (optional)" value={draft.notes} onChange={(e) => setDraft((p) => p && { ...p, notes: e.target.value })} />
            <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-2)' }}>
              <input type="checkbox" checked={draft.favorite} onChange={(e) => setDraft((p) => p && { ...p, favorite: e.target.checked })} />
              Pin as favorite
            </label>
            <button type="submit" className="sv-btn sv-btn-primary" style={{ padding: '8.5px' }}>
              {draft.id ? 'Save Changes' : 'Save Encrypted'}
            </button>
          </form>
        )}

        {/* --- VAULT TAB: DETAIL VIEW --- */}
        {tab === 'vault' && !draft && selected && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <button type="button" className="sv-btn sv-btn-ghost" onClick={() => { setSelectedId(null); setRevealPw(false); }}>
                <ArrowLeft size={14} /> Back
              </button>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  className="sv-btn sv-btn-ghost sv-btn-icon"
                  aria-label="Toggle favorite"
                  onClick={() =>
                    updateVault((v) => ({
                      ...v,
                      logins: v.logins.map((l) => (l.id === selected.id ? { ...l, favorite: !l.favorite } : l)),
                    }))
                  }
                >
                  <Star size={14} color={selected.favorite ? 'var(--warn)' : undefined} fill={selected.favorite ? 'var(--warn)' : 'none'} />
                </button>
                <button
                  type="button"
                  className="sv-btn sv-btn-ghost sv-btn-icon"
                  aria-label="Edit login"
                  onClick={() =>
                    setDraft({
                      id: selected.id,
                      title: selected.title,
                      url: selected.url,
                      username: selected.username,
                      password: selected.password,
                      totpRaw: selected.totp?.secret ?? '',
                      notes: selected.notes,
                      favorite: selected.favorite,
                    })
                  }
                >
                  <Pencil size={14} />
                </button>
                <button
                  type="button"
                  className="sv-btn sv-btn-danger sv-btn-icon"
                  aria-label="Move to trash"
                  onClick={() => {
                    const now = new Date().toISOString();
                    updateVault((v) => ({
                      ...v,
                      logins: v.logins.map((l) => (l.id === selected.id ? { ...l, deletedAt: now } : l)),
                    }));
                    setSelectedId(null);
                    notify('Moved to Trash');
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>

            <div className="sv-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <div className="sv-avatar sv-avatar-accent">{selected.title.slice(0, 1).toUpperCase()}</div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 15, letterSpacing: '-0.02em', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {selected.title}
                    </div>
                    {selected.url && (
                      <a
                        href={selected.url}
                        target="_blank"
                        rel="noreferrer"
                        style={{ fontSize: 11, color: 'var(--text-3)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                      >
                        {extractDomainLabel(selected.url)} <ExternalLink size={10} />
                      </a>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className="sv-btn sv-btn-accent"
                  onClick={async () => {
                    const res = await fillActiveTabLogin(selected.username, selected.password);
                    notify(res.ok ? 'Filled active tab' : (res.reason ?? 'No login form found'));
                  }}
                >
                  <Zap size={12} /> Fill
                </button>
              </div>

              <div className="sv-field">
                <div style={{ minWidth: 0 }}>
                  <div className="sv-field-label">Username</div>
                  <div className="sv-field-val">{selected.username || '—'}</div>
                </div>
                <button type="button" className="sv-btn sv-btn-ghost sv-btn-icon" aria-label="Copy username" onClick={() => void copyText(selected.username, 'Username')}>
                  <Copy size={13} />
                </button>
              </div>

              <div className="sv-field">
                <div style={{ minWidth: 0 }}>
                  <div className="sv-field-label">Password</div>
                  <div className="sv-field-val mono">{revealPw ? selected.password : '••••••••••••••'}</div>
                </div>
                <div style={{ display: 'flex', gap: 2 }}>
                  <button type="button" className="sv-btn sv-btn-ghost sv-btn-icon" aria-label={revealPw ? 'Hide password' : 'Reveal password'} onClick={() => setRevealPw((v) => !v)}>
                    {revealPw ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                  <button type="button" className="sv-btn sv-btn-ghost sv-btn-icon" aria-label="Copy password" onClick={() => void copyText(selected.password, 'Password')}>
                    <Copy size={13} />
                  </button>
                </div>
              </div>

              {selected.totp && totp && (
                <div className="sv-field" style={{ background: 'var(--accent-soft)', flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div className="sv-field-label" style={{ color: 'var(--accent)' }}>2FA Code · {totp.left}s</div>
                      <div className="mono" style={{ fontSize: 18, fontWeight: 700, letterSpacing: '0.14em', color: 'var(--accent)' }}>
                        {totp.code.slice(0, 3)} {totp.code.slice(3)}
                      </div>
                    </div>
                    <button type="button" className="sv-btn sv-btn-accent" onClick={() => void copyText(totp.code, '2FA code')}>
                      <Copy size={12} /> Copy
                    </button>
                  </div>
                  <div className="sv-meter" style={{ background: 'rgba(5,150,105,0.18)' }}>
                    <div className="sv-meter-fill" style={{ width: `${(totp.left / totp.period) * 100}%`, background: 'var(--accent)' }} />
                  </div>
                </div>
              )}

              {selected.notes && (
                <div style={{ fontSize: 12, color: 'var(--text-2)', whiteSpace: 'pre-wrap' }}>{selected.notes}</div>
              )}

              {selected.passwordHistory.length > 0 && (
                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div className="sv-field-label" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <History size={11} /> History ({selected.passwordHistory.length})
                  </div>
                  {selected.passwordHistory.slice(0, 5).map((h, i) => (
                    <div key={`${h.changedAt}-${i}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5 }}>
                      <span style={{ color: 'var(--text-2)' }}>
                        {new Date(h.changedAt).toLocaleDateString()} · <span className="sv-badge sv-badge-muted">{h.source ?? 'edit'}</span>
                      </span>
                      <button type="button" className="sv-btn" style={{ padding: '3px 7px', fontSize: 10.5 }} onClick={() => void copyText(h.password, 'Old password')}>
                        Copy
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* --- VAULT TAB: LIST VIEW --- */}
        {tab === 'vault' && !draft && !selected && (
          <>
            <div style={{ display: 'flex', gap: 6 }}>
              <div className="sv-search-wrap">
                <Search size={13} className="sv-search-icon" />
                <input
                  type="search"
                  className="sv-input sv-search-input"
                  placeholder="Search logins… (Enter opens)"
                  autoFocus
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && filteredLogins.length === 1) {
                      setSelectedId(filteredLogins[0]!.id);
                    }
                  }}
                />
              </div>
              <button
                type="button"
                className="sv-btn sv-btn-primary"
                onClick={async () => {
                  const t = await getActiveTabInfo();
                  const d = emptyDraft();
                  if (t && /^https?:/i.test(t.url)) {
                    d.title = extractDomainLabel(t.url);
                    d.url = t.url;
                  }
                  setDraft(d);
                }}
              >
                <Plus size={13} /> Add
              </button>
            </div>

            {pendingSaves.length > 0 && (
              <div className="sv-banner sv-banner-accent">
                <span>{pendingSaves.length} login(s) captured automatically</span>
                <button type="button" className="sv-btn sv-btn-accent" style={{ padding: '4px 9px' }} onClick={() => void handleAcceptPending()}>
                  Save All
                </button>
              </div>
            )}

            {dupLogins.length > 0 && (
              <button type="button" className="sv-banner sv-banner-warn" style={{ width: '100%', cursor: 'pointer' }} onClick={() => setTab('merge')}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <GitMerge size={13} /> {dupLogins.length} duplicate group(s) found
                </span>
                <span className="sv-badge sv-badge-warn">Merge →</span>
              </button>
            )}

            {siteMatches.length > 0 && !search && (
              <>
                <div className="sv-sec-label">This Site</div>
                <div className="sv-list-group">
                  {siteMatches.map((m) => (
                    <div key={`site-${m.id}`} className="sv-item" style={{ cursor: 'default' }}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(m.id)}
                        style={{ display: 'flex', alignItems: 'center', gap: 9, flex: 1, minWidth: 0, border: 'none', background: 'transparent', textAlign: 'left', padding: 0, cursor: 'pointer' }}
                      >
                        <div className="sv-avatar sv-avatar-accent">{m.title.slice(0, 1).toUpperCase()}</div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.title}</div>
                          <div style={{ fontSize: 11, color: 'var(--text-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.username}</div>
                        </div>
                      </button>
                      <button
                        type="button"
                        className="sv-btn sv-btn-accent"
                        style={{ padding: '4px 9px' }}
                        onClick={async () => {
                          const res = await fillActiveTabLogin(m.username, m.password);
                          notify(res.ok ? 'Filled login form' : (res.reason ?? 'No form found'));
                        }}
                      >
                        <Zap size={11} /> Fill
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}

            {filteredLogins.length === 0 ? (
              <div className="sv-card" style={{ textAlign: 'center', padding: 18, gap: 9 }}>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>Bring your passwords in</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-2)' }}>
                  Export your CSV from Brave/Chrome, then paste it below — file pickers close browser popups, pasting works instantly!
                </div>
                <button type="button" className="sv-btn" onClick={() => void openBrowserPasswordExportPage()}>
                  <ExternalLink size={12} /> Open Browser Password Export
                </button>
                <button type="button" className="sv-btn sv-btn-primary" onClick={() => setShowPasteImport((v) => !v)}>
                  <Upload size={12} /> Paste CSV Here (Instant)
                </button>
                {showPasteImport && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, textAlign: 'left' }}>
                    <textarea
                      className="sv-input mono"
                      rows={4}
                      placeholder={'name,url,username,password\nGitHub,https://github.com,you@mail.com,secret'}
                      value={pasteCsv}
                      onChange={(e) => setPasteCsv(e.target.value)}
                    />
                    <button type="button" className="sv-btn sv-btn-accent" onClick={() => handleImportCsvText(pasteCsv)}>
                      Import &amp; Encrypt
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="sv-sec-label">All Logins ({filteredLogins.length})</div>
                <div className="sv-list-group">
                  {filteredLogins.map((item) => {
                    const s = estimatePasswordStrength(item.password);
                    return (
                      <button key={item.id} type="button" className="sv-item" onClick={() => setSelectedId(item.id)}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                          <div className="sv-avatar">{item.title.slice(0, 1).toUpperCase()}</div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.title}</span>
                              {item.favorite && <Star size={10} color="var(--warn)" fill="var(--warn)" />}
                            </div>
                            <div style={{ fontSize: 11, color: 'var(--text-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {item.username || extractDomainLabel(item.url)}
                            </div>
                          </div>
                        </div>
                        <span className={`sv-badge ${s.score <= 1 ? 'sv-badge-bad' : s.score === 2 ? 'sv-badge-warn' : 'sv-badge-ok'}`}>
                          {s.score <= 1 ? 'Weak' : s.score === 2 ? 'Fair' : 'Strong'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </>
        )}

        {/* --- MERGE TAB --- */}
        {tab === 'merge' && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
              <strong style={{ fontSize: 13.5 }}>Merge &amp; Dedupe</strong>
              <div style={{ display: 'flex', gap: 6 }}>
                <select
                  className="sv-input"
                  style={{ width: 'auto', padding: '4px 7px', fontSize: 11 }}
                  value={mergeStrategy}
                  onChange={(e) => setMergeStrategy(e.target.value as LoginMergeStrategy)}
                >
                  <option value="keep-newest">Newest</option>
                  <option value="keep-stronger">Stronger</option>
                  <option value="auto">Auto</option>
                </select>
                {dupCount > 1 && (
                  <button
                    type="button"
                    className="sv-btn sv-btn-accent"
                    onClick={() => {
                      const now = new Date().toISOString();
                      updateVault((v) => {
                        let logins = [...v.logins];
                        for (const g of dupLogins) {
                          const res = mergeLogins(g.items, { strategy: mergeStrategy });
                          const trashed = new Set(res.trashedIds);
                          logins = logins.map((l) => (l.id === res.merged.id ? res.merged : trashed.has(l.id) ? { ...l, deletedAt: now } : l));
                        }
                        let bookmarks = [...v.bookmarks];
                        for (const g of dupBookmarks) {
                          const res = mergeBookmarks(g.items);
                          const trashed = new Set(res.trashedIds);
                          bookmarks = bookmarks.map((b) => (b.id === res.merged.id ? res.merged : trashed.has(b.id) ? { ...b, deletedAt: now } : b));
                        }
                        return { ...v, logins, bookmarks };
                      });
                      notify('All duplicates merged safely');
                    }}
                  >
                    Merge All
                  </button>
                )}
              </div>
            </div>

            {dupCount === 0 ? (
              <div className="sv-card" style={{ textAlign: 'center', padding: 24, gap: 6 }}>
                <Check size={20} color="var(--accent)" style={{ margin: '0 auto' }} />
                <div style={{ fontWeight: 700 }}>Everything is clean</div>
                <div style={{ fontSize: 11.5, color: 'var(--text-3)' }}>No duplicate logins or bookmarks detected.</div>
              </div>
            ) : (
              <div className="sv-list-group">
                {dupLogins.map((g) => (
                  <div key={g.id} className="sv-item" style={{ cursor: 'default' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.label}</div>
                      <span className="sv-badge sv-badge-warn">{g.items.length} logins · keeps old pw</span>
                    </div>
                    <button
                      type="button"
                      className="sv-btn sv-btn-primary"
                      onClick={() => {
                        const res = mergeLogins(g.items, { strategy: mergeStrategy });
                        const trashed = new Set(res.trashedIds);
                        const now = new Date().toISOString();
                        updateVault((v) => ({
                          ...v,
                          logins: v.logins.map((l) => (l.id === res.merged.id ? res.merged : trashed.has(l.id) ? { ...l, deletedAt: now } : l)),
                        }));
                        notify(`Merged ${g.items.length} logins`);
                      }}
                    >
                      <GitMerge size={12} /> Merge
                    </button>
                  </div>
                ))}
                {dupBookmarks.map((g) => (
                  <div key={g.id} className="sv-item" style={{ cursor: 'default' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{extractDomainLabel(g.canonicalUrl)}</div>
                      <span className="sv-badge sv-badge-muted">{g.items.length} duplicate bookmarks</span>
                    </div>
                    <button
                      type="button"
                      className="sv-btn sv-btn-primary"
                      onClick={() => {
                        const res = mergeBookmarks(g.items);
                        const trashed = new Set(res.trashedIds);
                        const now = new Date().toISOString();
                        updateVault((v) => ({
                          ...v,
                          bookmarks: v.bookmarks.map((b) => (b.id === res.merged.id ? res.merged : trashed.has(b.id) ? { ...b, deletedAt: now } : b)),
                        }));
                        notify(`Merged ${g.items.length} bookmarks`);
                      }}
                    >
                      Merge
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* --- MARKS (BOOKMARKS) TAB --- */}
        {tab === 'marks' && (
          <>
            <div style={{ display: 'flex', gap: 6 }}>
              <div className="sv-search-wrap">
                <Search size={13} className="sv-search-icon" />
                <input type="search" className="sv-input sv-search-input" placeholder="Search bookmarks…" value={bmSearch} onChange={(e) => setBmSearch(e.target.value)} />
              </div>
              <button
                type="button"
                className="sv-btn sv-btn-primary"
                onClick={async () => {
                  const t = await getActiveTabInfo();
                  if (!t || !/^https?:/i.test(t.url)) {
                    notify('Open a website tab first');
                    return;
                  }
                  const now = new Date().toISOString();
                  const bm: Bookmark = {
                    id: crypto.randomUUID(),
                    type: 'bookmark',
                    title: t.title || t.url,
                    url: t.url,
                    canonicalUrl: canonicalizeBookmarkUrl(t.url),
                    description: '',
                    folderId: null,
                    tags: ['saved'],
                    favorite: false,
                    order: activeBookmarks.length,
                    createdAt: now,
                    updatedAt: now,
                    version: 1,
                    archived: false,
                    deletedAt: null,
                  };
                  updateVault((v) => ({ ...v, bookmarks: [bm, ...v.bookmarks] }));
                  notify('Saved current tab');
                }}
              >
                <Plus size={13} /> Save
              </button>
              <button type="button" className="sv-btn sv-btn-icon" title="Sync all browser bookmarks" aria-label="Sync browser bookmarks" onClick={() => void syncBookmarksFromBrowser(false)}>
                <RefreshCw size={13} />
              </button>
            </div>

            {filteredBookmarks.length === 0 ? (
              <div className="sv-card" style={{ textAlign: 'center', padding: 20, color: 'var(--text-3)' }}>
                Click the refresh icon to auto-import all Chrome/Brave bookmarks.
              </div>
            ) : (
              <div className="sv-list-group">
                {filteredBookmarks.slice(0, 100).map((b) => (
                  <div key={b.id} className="sv-item" style={{ cursor: 'default' }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <a
                        href={b.url}
                        target="_blank"
                        rel="noreferrer"
                        style={{ fontWeight: 600, fontSize: 12.5, color: 'var(--text)', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 4 }}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.title}</span>
                        <ExternalLink size={10} color="var(--text-3)" />
                      </a>
                      <div style={{ fontSize: 10.5, color: 'var(--text-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {extractDomainLabel(b.url)}{b.tags[0] ? ` · ${b.tags[0]}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="sv-btn sv-btn-ghost sv-btn-icon"
                      aria-label="Move bookmark to trash"
                      onClick={() => {
                        const now = new Date().toISOString();
                        updateVault((v) => ({
                          ...v,
                          bookmarks: v.bookmarks.map((x) => (x.id === b.id ? { ...x, deletedAt: now } : x)),
                        }));
                        notify('Moved to Trash');
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* --- GENERATOR TAB (LIVE AUTO-UPDATE) --- */}
        {tab === 'gen' && (
          <div className="sv-card" style={{ gap: 12 }}>
            <div className="sv-seg">
              <button type="button" className={genMode === 'password' ? 'active' : ''} onClick={() => setGenMode('password')}>
                Password
              </button>
              <button type="button" className={genMode === 'passphrase' ? 'active' : ''} onClick={() => setGenMode('passphrase')}>
                Passphrase
              </button>
            </div>

            <div className="mono" style={{ background: 'var(--surface-2)', padding: '14px 12px', borderRadius: 9, fontSize: 14.5, fontWeight: 600, wordBreak: 'break-all', textAlign: 'center', letterSpacing: '0.02em' }}>
              {genVal}
            </div>

            <div className="sv-meter">
              <div
                className="sv-meter-fill"
                style={{
                  width: `${Math.min(100, (genStrength.score + 1) * 20)}%`,
                  background: genStrength.score >= 3 ? 'var(--accent)' : genStrength.score === 2 ? 'var(--warn)' : 'var(--danger)',
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className={`sv-badge ${genStrength.score >= 3 ? 'sv-badge-ok' : genStrength.score === 2 ? 'sv-badge-warn' : 'sv-badge-bad'}`}>
                {genStrength.label} · {genStrength.entropyBits} bits
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="sv-btn" onClick={() => setGenSeed((s) => s + 1)}>
                  <RefreshCw size={12} /> New
                </button>
                <button type="button" className="sv-btn sv-btn-primary" onClick={() => void copyText(genVal, 'Password')}>
                  <Copy size={12} /> Copy
                </button>
              </div>
            </div>

            {genMode === 'password' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-2)' }}>Length</span>
                    <strong>{genLen}</strong>
                  </span>
                  <input type="range" min={10} max={48} value={genLen} onChange={(e) => setGenLen(Number(e.target.value))} />
                </label>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-2)' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><input type="checkbox" checked={genUpper} onChange={(e) => setGenUpper(e.target.checked)} /> Uppercase</label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><input type="checkbox" checked={genDigits} onChange={(e) => setGenDigits(e.target.checked)} /> Numbers</label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><input type="checkbox" checked={genSymbols} onChange={(e) => setGenSymbols(e.target.checked)} /> Symbols</label>
                </div>
              </div>
            ) : (
              <label style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-2)' }}>Words</span>
                  <strong>{genWords}</strong>
                </span>
                <input type="range" min={4} max={9} value={genWords} onChange={(e) => setGenWords(Number(e.target.value))} />
              </label>
            )}
          </div>
        )}

        {/* --- MORE TAB --- */}
        {tab === 'more' && (
          <>
            <div className="sv-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Activity size={14} color="var(--accent)" /> Vault Health
                </strong>
                <span style={{ fontSize: 19, fontWeight: 700, letterSpacing: '-0.03em', color: health.score >= 80 ? 'var(--accent)' : health.score >= 55 ? 'var(--warn)' : 'var(--danger)' }}>
                  {health.score}<span style={{ fontSize: 11, color: 'var(--text-3)' }}>/100</span>
                </span>
              </div>
              <div className="sv-stats">
                <div className="sv-stat">
                  <div className="sv-stat-num" style={{ color: health.weakLogins.length > 0 ? 'var(--danger)' : undefined }}>{health.weakLogins.length}</div>
                  <div className="sv-stat-lbl">Weak</div>
                </div>
                <div className="sv-stat">
                  <div className="sv-stat-num" style={{ color: health.reusedGroups.length > 0 ? 'var(--warn)' : undefined }}>{health.reusedGroups.length}</div>
                  <div className="sv-stat-lbl">Reused</div>
                </div>
                <div className="sv-stat">
                  <div className="sv-stat-num" style={{ color: dupCount > 0 ? 'var(--warn)' : undefined }}>{dupCount}</div>
                  <div className="sv-stat-lbl">Duplicates</div>
                </div>
              </div>
              {dupCount > 0 && (
                <button type="button" className="sv-btn sv-btn-accent" onClick={() => setTab('merge')}>
                  <Zap size={12} /> Auto-Clean {dupCount} Duplicate Group(s)
                </button>
              )}
            </div>

            <div className="sv-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5 }}>
                <span><strong>Quick Access</strong> <span style={{ color: 'var(--text-3)', fontSize: 11 }}>(No password)</span></span>
                <label className="sv-switch">
                  <input
                    type="checkbox"
                    checked={quickAccess}
                    onChange={async (e) => {
                      if (e.target.checked) {
                        const s = await readSessionString(SESSION_UNLOCK_KEY);
                        if (s) {
                          await writeLocalString(QUICK_KEY_STORAGE, s);
                          setQuickAccess(true);
                          notify('Quick Access enabled');
                        } else {
                          notify('Unlock once with password first');
                        }
                      } else {
                        const q = await readLocalString(QUICK_KEY_STORAGE);
                        await removeLocalKeys([QUICK_KEY_STORAGE]);
                        if (q) await writeSessionString(SESSION_UNLOCK_KEY, q);
                        setQuickAccess(false);
                        notify('Password prompt enabled');
                      }
                    }}
                  />
                </label>
              </div>
            </div>

            <div className="sv-card">
              <strong style={{ fontSize: 12.5 }}>Sync &amp; Import</strong>
              <button type="button" className="sv-btn" onClick={() => void syncBookmarksFromBrowser(false)}>
                <RefreshCw size={12} /> Sync Browser Bookmarks
              </button>
              <button type="button" className="sv-btn" onClick={() => void openBrowserPasswordExportPage()}>
                <ExternalLink size={12} /> Open Browser Password Export
              </button>
              <button type="button" className="sv-btn" onClick={() => setShowPasteImport((v) => !v)}>
                <Upload size={12} /> Import Passwords (Paste CSV)
              </button>
              {showPasteImport && (
                <>
                  <textarea
                    className="sv-input mono"
                    rows={3}
                    placeholder="Paste Chrome/Brave/Bitwarden CSV content here…"
                    value={pasteCsv}
                    onChange={(e) => setPasteCsv(e.target.value)}
                  />
                  <button type="button" className="sv-btn sv-btn-accent" onClick={() => handleImportCsvText(pasteCsv)}>
                    Import CSV Now
                  </button>
                </>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                <button
                  type="button"
                  className="sv-btn"
                  onClick={async () => {
                    const backup = await createEncryptedBackup(vault, keys);
                    downloadFile('syncvault-backup.syncvault.json', JSON.stringify(backup, null, 2), 'application/json');
                    notify('Encrypted backup saved');
                  }}
                >
                  <Download size={12} /> Backup
                </button>
                <button
                  type="button"
                  className="sv-btn"
                  onClick={() => {
                    downloadFile('syncvault-passwords.csv', exportLoginsToCsv(vault.logins), 'text/csv');
                    notify('CSV exported');
                  }}
                >
                  <Download size={12} /> CSV
                </button>
              </div>
              <button
                type="button"
                className="sv-btn"
                onClick={() => {
                  downloadFile('syncvault-bookmarks.html', exportBookmarksToNetscapeHtml(vault.bookmarks, vault.folders), 'text/html');
                  notify('Bookmarks HTML exported');
                }}
              >
                <Download size={12} /> Export Bookmarks HTML
              </button>
              <label className="sv-btn" style={{ cursor: 'pointer' }}>
                <Upload size={12} /> Restore Backup File
                <input
                  type="file"
                  accept=".json"
                  hidden
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      const restored = await restoreEncryptedBackup(JSON.parse(await f.text()) as EncryptedBackupFile, keys);
                      updateVault(() => restored);
                      notify('Backup restored');
                    } catch {
                      notify('Invalid backup or wrong key');
                    }
                  }}
                />
              </label>
            </div>

            {(trashedLogins.length > 0 || trashedBookmarks.length > 0) && (
              <div className="sv-card">
                <button
                  type="button"
                  className="sv-btn sv-btn-ghost"
                  style={{ justifyContent: 'space-between', padding: '2px 0' }}
                  onClick={() => setShowTrash((v) => !v)}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 700, color: 'var(--text)' }}>
                    <Trash2 size={13} /> Trash ({trashedLogins.length + trashedBookmarks.length})
                  </span>
                  <span style={{ fontSize: 11 }}>{showTrash ? 'Hide' : 'Show'}</span>
                </button>
                {showTrash && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {trashedLogins.map((l) => (
                      <div key={l.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.title}</span>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button type="button" className="sv-btn" style={{ padding: '3px 7px', fontSize: 10.5 }} onClick={() => updateVault((v) => ({ ...v, logins: v.logins.map((x) => (x.id === l.id ? { ...x, deletedAt: null } : x)) }))}>
                            <RotateCcw size={10} /> Restore
                          </button>
                          <button type="button" className="sv-btn sv-btn-danger" style={{ padding: '3px 6px', fontSize: 10.5 }} onClick={() => updateVault((v) => ({ ...v, logins: v.logins.filter((x) => x.id !== l.id) }))}>
                            ×
                          </button>
                        </div>
                      </div>
                    ))}
                    {trashedBookmarks.map((b) => (
                      <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.title}</span>
                        <button type="button" className="sv-btn" style={{ padding: '3px 7px', fontSize: 10.5 }} onClick={() => updateVault((v) => ({ ...v, bookmarks: v.bookmarks.map((x) => (x.id === b.id ? { ...x, deletedAt: null } : x)) }))}>
                          <RotateCcw size={10} /> Restore
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="sv-credit" style={{ marginTop: 'auto', paddingTop: 4 }}>
              SyncVault v0.5 · Alt+Shift+L autofill · Developed by{' '}
              <a href="https://projuktilabs.tech/" target="_blank" rel="noreferrer">Projukti Labs</a>
            </div>
          </>
        )}
      </main>

      {/* BOTTOM NAVIGATION */}
      <nav className="sv-tabs" aria-label="Vault navigation">
        <button type="button" className={`sv-tab ${tab === 'vault' ? 'active' : ''}`} onClick={() => setTab('vault')}>
          <KeyRound size={15} />
          <span>Vault</span>
        </button>
        <button type="button" className={`sv-tab ${tab === 'merge' ? 'active' : ''}`} onClick={() => setTab('merge')}>
          <GitMerge size={15} />
          <span>Merge</span>
          {dupCount > 0 && <span className="sv-tab-count">{dupCount}</span>}
        </button>
        <button type="button" className={`sv-tab ${tab === 'marks' ? 'active' : ''}`} onClick={() => setTab('marks')}>
          <BookmarkIcon size={15} />
          <span>Marks</span>
        </button>
        <button type="button" className={`sv-tab ${tab === 'gen' ? 'active' : ''}`} onClick={() => setTab('gen')}>
          <RefreshCw size={15} />
          <span>Gen</span>
        </button>
        <button type="button" className={`sv-tab ${tab === 'more' ? 'active' : ''}`} onClick={() => setTab('more')}>
          <Activity size={15} />
          <span>More</span>
        </button>
      </nav>

      {toast && <div className="sv-toast" role="status"><Check size={12} /> {toast}</div>}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<PopupApp />);
