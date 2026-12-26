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
  Plus,
  RefreshCw,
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
  type Bookmark,
  type DecryptedVault,
  type LoginItem,
  type LoginMergeStrategy,
  type VaultKeyMetadata,
} from '@syncvault/core';
import {
  createNewVault,
  decryptJson,
  encryptJson,
  generateTotpCode,
  lockVaultKeys,
  unlockVaultWithPassword,
  type UnlockedVaultKeys,
} from '@syncvault/crypto-web';
import {
  createEncryptedBackup,
  exportLoginsToCsv,
  parsePasswordsCsv,
} from '@syncvault/import-export';
import {
  fillActiveTabLogin,
  getActiveTabInfo,
  openSidePanelIfSupported,
  readLocalString,
  removeLocalKeys,
  writeLocalString,
} from './ext-storage';
import './popup.css';

const META_KEY = 'sv_ext_meta_v1';
const VAULT_KEY = 'sv_ext_vault_v1';
const THEME_KEY = 'sv_ext_theme_v1';

type Tab = 'vault' | 'merge' | 'bookmarks' | 'gen' | 'more';

function makeDemoVault(vaultId: string): DecryptedVault {
  const now = new Date().toISOString();
  return {
    vaultId,
    folders: [],
    notes: [],
    logins: [
      {
        id: '20000000-0000-4000-8000-000000000001',
        type: 'login',
        title: 'GitHub',
        url: 'https://github.com/login',
        origin: 'https://github.com',
        username: 'dev@projuktilabs.tech',
        password: 'G!tHub#2026$StrongKey99',
        notes: 'Primary engineering account.',
        folderId: null,
        tags: ['work', 'code'],
        favorite: true,
        createdAt: '2026-01-12T10:00:00.000Z',
        updatedAt: '2026-12-10T10:00:00.000Z',
        passwordChangedAt: '2026-12-10T10:00:00.000Z',
        lastUsedAt: now,
        customFields: [],
        passwordHistory: [
          { password: 'OldGitHub!Password2025', changedAt: '2026-05-01T10:00:00.000Z', source: 'edit' },
        ],
        totp: {
          secret: 'JBSWY3DPEHPK3PXP',
          algorithm: 'SHA-1',
          digits: 6,
          period: 30,
          issuer: 'GitHub',
        },
        version: 2,
        archived: false,
        deletedAt: null,
      },
      {
        id: '20000000-0000-4000-8000-000000000002',
        type: 'login',
        title: 'GitHub (Imported)',
        url: 'https://github.com/session',
        origin: 'https://github.com',
        username: 'dev@projuktilabs.tech',
        password: 'LegacyGitHub!Pass2024',
        notes: 'Imported duplicate from browser CSV.',
        folderId: null,
        tags: ['imported'],
        favorite: false,
        createdAt: '2025-11-02T10:00:00.000Z',
        updatedAt: '2026-10-04T10:00:00.000Z',
        passwordChangedAt: '2025-11-02T10:00:00.000Z',
        lastUsedAt: null,
        customFields: [],
        passwordHistory: [],
        totp: null,
        version: 1,
        archived: false,
        deletedAt: null,
      },
      {
        id: '20000000-0000-4000-8000-000000000003',
        type: 'login',
        title: 'Legacy Forum',
        url: 'http://forum.example.org/login',
        origin: 'http://forum.example.org',
        username: 'member_user',
        password: 'password123',
        notes: 'Update weak password.',
        folderId: null,
        tags: ['legacy'],
        favorite: false,
        createdAt: '2024-03-01T10:00:00.000Z',
        updatedAt: '2024-03-01T10:00:00.000Z',
        passwordChangedAt: '2024-03-01T10:00:00.000Z',
        lastUsedAt: null,
        customFields: [],
        passwordHistory: [],
        totp: null,
        version: 1,
        archived: false,
        deletedAt: null,
      },
    ],
    bookmarks: [
      {
        id: '40000000-0000-4000-8000-000000000001',
        type: 'bookmark',
        title: 'Projukti Labs',
        url: 'https://projuktilabs.tech/',
        canonicalUrl: canonicalizeBookmarkUrl('https://projuktilabs.tech/'),
        description: 'Official site of Projukti Labs.',
        folderId: null,
        tags: ['labs'],
        favorite: true,
        order: 0,
        createdAt: now,
        updatedAt: now,
        version: 1,
        archived: false,
        deletedAt: null,
      },
      {
        id: '40000000-0000-4000-8000-000000000002',
        type: 'bookmark',
        title: 'MDN Web Crypto API',
        url: 'https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API',
        canonicalUrl: canonicalizeBookmarkUrl('https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API'),
        description: 'SubtleCrypto docs.',
        folderId: null,
        tags: ['docs'],
        favorite: false,
        order: 1,
        createdAt: now,
        updatedAt: now,
        version: 1,
        archived: false,
        deletedAt: null,
      },
      {
        id: '40000000-0000-4000-8000-000000000003',
        type: 'bookmark',
        title: 'MDN Web Crypto (UTM Copy)',
        url: 'https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API/?utm_source=social',
        canonicalUrl: canonicalizeBookmarkUrl('https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API/?utm_source=social'),
        description: 'Duplicate bookmark to test Merge.',
        folderId: null,
        tags: ['imported'],
        favorite: false,
        order: 2,
        createdAt: now,
        updatedAt: now,
        version: 1,
        archived: false,
        deletedAt: null,
      },
    ],
  };
}

function downloadFile(name: string, content: string, type = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function PopupApp() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [loading, setLoading] = useState(true);
  const [meta, setMeta] = useState<VaultKeyMetadata | null>(null);
  const [keys, setKeys] = useState<UnlockedVaultKeys | null>(null);
  const [vault, setVault] = useState<DecryptedVault | null>(null);

  const [pwInput, setPwInput] = useState('');
  const [authErr, setAuthErr] = useState('');
  const [busy, setBusy] = useState(false);

  const [tab, setTab] = useState<Tab>('vault');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [revealPw, setRevealPw] = useState(false);
  const [showAddLogin, setShowAddLogin] = useState(false);
  const [draftLogin, setDraftLogin] = useState({ title: '', url: '', username: '', password: '', notes: '' });
  const [mergeStrategy, setMergeStrategy] = useState<LoginMergeStrategy>('keep-newest');
  const [totp, setTotp] = useState<{ code: string; left: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Generator state
  const [genMode, setGenMode] = useState<'password' | 'passphrase'>('password');
  const [genLen, setGenLen] = useState(20);
  const [genSymbols, setGenSymbols] = useState(true);
  const [genDigits, setGenDigits] = useState(true);
  const [genUpper, setGenUpper] = useState(true);
  const [genWords, setGenWords] = useState(5);
  const [genVal, setGenVal] = useState(() =>
    generatePassword({ length: 20, uppercase: true, lowercase: true, digits: true, symbols: true, excludeAmbiguous: true }),
  );

  useEffect(() => {
    void (async () => {
      const savedTheme = await readLocalString(THEME_KEY);
      if (savedTheme === 'dark' || savedTheme === 'light') {
        setTheme(savedTheme);
      }
      const rawMeta = await readLocalString(META_KEY);
      if (rawMeta) {
        try {
          setMeta(JSON.parse(rawMeta) as VaultKeyMetadata);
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

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((c) => (c === msg ? null : c)), 2200);
  };

  const toggleTheme = async () => {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    await writeLocalString(THEME_KEY, next);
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

  const handleInitVault = async (demo: boolean) => {
    const pw = demo ? pwInput.trim() || 'SyncVaultDemo2026!' : pwInput;
    if (pw.length < 8) {
      setAuthErr('Use at least 8 characters');
      return;
    }
    setBusy(true);
    setAuthErr('');
    try {
      const created = await createNewVault(pw, { kdfIterations: 100_000 });
      const initial: DecryptedVault = demo
        ? makeDemoVault(created.keys.vaultId)
        : { vaultId: created.keys.vaultId, logins: [], notes: [], bookmarks: [], folders: [] };
      await writeLocalString(META_KEY, JSON.stringify(created.metadata));
      await saveVault(initial, created.keys);
      setMeta(created.metadata);
      setKeys(created.keys);
      setVault(initial);
      setPwInput('');
      notify(demo ? 'Demo vault unlocked (local E2EE)' : 'Encrypted vault created');
    } catch {
      setAuthErr('Could not create local vault');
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
      const unlocked = await unlockVaultWithPassword(pwInput, meta);
      const raw = await readLocalString(VAULT_KEY);
      if (!raw) throw new Error('Missing vault');
      const loaded = await decryptJson<DecryptedVault>(unlocked.itemKey, JSON.parse(raw), {
        v: 1,
        purpose: 'ext-vault-snapshot',
        recordId: meta.vaultId,
        version: 1,
      });
      setKeys(unlocked);
      setVault(loaded);
      setPwInput('');
    } catch {
      setAuthErr('Wrong master password');
    } finally {
      setBusy(false);
    }
  };

  const handleLock = () => {
    lockVaultKeys(keys);
    setKeys(null);
    setVault(null);
    setSelectedId(null);
    setRevealPw(false);
    setShowAddLogin(false);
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
  const activeBookmarks = useMemo(() => (vault?.bookmarks ?? []).filter((b) => !b.deletedAt), [vault]);
  const dupLogins = useMemo(() => findDuplicateLoginGroups(activeLogins), [activeLogins]);
  const dupBookmarks = useMemo(() => findDuplicateBookmarkGroups(activeBookmarks), [activeBookmarks]);
  const health = useMemo(() => analyzeVaultHealth(activeLogins), [activeLogins]);
  const dupCount = dupLogins.length + dupBookmarks.length;

  const filteredLogins = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeLogins
      .filter((l) => !q || l.title.toLowerCase().includes(q) || l.username.toLowerCase().includes(q) || l.url.toLowerCase().includes(q))
      .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.title.localeCompare(b.title));
  }, [activeLogins, search]);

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
        if (!stop) setTotp({ code: res.code, left: res.secondsRemaining });
      } catch {
        if (!stop) setTotp(null);
      }
    };
    void tick();
    const id = setInterval(() => void tick(), 1000);
    return () => { stop = true; clearInterval(id); };
  }, [selected?.id, selected?.totp?.secret]);

  const regenerate = () => {
    if (genMode === 'password') {
      setGenVal(generatePassword({ length: genLen, uppercase: genUpper, lowercase: true, digits: genDigits, symbols: genSymbols, excludeAmbiguous: true }));
    } else {
      setGenVal(generatePassphrase({ words: genWords, separator: '-', capitalize: true, includeNumber: true }));
    }
  };

  if (loading) {
    return (
      <div className="ext-app" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ color: 'var(--sv-text-subtle)', fontSize: 12 }}>Loading SyncVault…</span>
      </div>
    );
  }

  // --- LOCKED / FIRST-RUN ONBOARDING ---
  if (!vault || !keys) {
    return (
      <div className="ext-app">
        <header className="ext-header">
          <div className="ext-brand">
            <div className="ext-logo"><ShieldCheck size={16} /></div>
            <div>
              <div className="ext-title">SyncVault</div>
              <div className="ext-subtitle">Local-first E2EE Vault</div>
            </div>
          </div>
          <button type="button" className="ext-btn ext-btn-icon" aria-label="Toggle theme" onClick={() => void toggleTheme()}>
            {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
          </button>
        </header>

        <main className="ext-onboard">
          <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center' }}>
            <div className="ext-logo" style={{ width: 42, height: 42, borderRadius: 12 }}>
              <Lock size={20} />
            </div>
            <h1 style={{ margin: 0, fontSize: 18, letterSpacing: '-0.02em' }}>
              {meta ? 'Unlock your vault' : 'Your private vault'}
            </h1>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--sv-text-muted)', maxWidth: 280 }}>
              {meta
                ? 'Enter your master password to decrypt your logins & bookmarks locally.'
                : 'Works 100% offline right here. Encrypted with AES-256-GCM — no account or server needed.'}
            </p>
          </div>

          {meta ? (
            <form onSubmit={handleUnlock} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <input
                type="password"
                className="ext-input"
                placeholder="Master password"
                value={pwInput}
                onChange={(e) => setPwInput(e.target.value)}
                required
                autoFocus
              />
              {authErr && <div className="ext-badge ext-badge-danger" style={{ justifyContent: 'center', padding: 6 }}>{authErr}</div>}
              <button type="submit" className="ext-btn ext-btn-primary" style={{ padding: '9px 12px' }} disabled={busy}>
                <Lock size={14} /> {busy ? 'Decrypting…' : 'Unlock Vault'}
              </button>
              <button
                type="button"
                className="ext-btn"
                onClick={async () => {
                  await removeLocalKeys([META_KEY, VAULT_KEY]);
                  setMeta(null);
                  setAuthErr('');
                }}
              >
                Reset local vault
              </button>
            </form>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <input
                type="password"
                className="ext-input"
                placeholder="Choose master password (min 8 chars)"
                value={pwInput}
                onChange={(e) => setPwInput(e.target.value)}
              />
              {authErr && <div className="ext-badge ext-badge-danger" style={{ justifyContent: 'center', padding: 6 }}>{authErr}</div>}
              <button type="button" className="ext-btn ext-btn-primary" style={{ padding: '9px 12px' }} disabled={busy} onClick={() => void handleInitVault(false)}>
                <ShieldCheck size={14} /> {busy ? 'Creating…' : 'Create Vault'}
              </button>
              <button type="button" className="ext-btn" disabled={busy} onClick={() => void handleInitVault(true)}>
                <Zap size={14} /> Try Demo Vault (with sample data)
              </button>
            </div>
          )}

          <div style={{ fontSize: 10.5, color: 'var(--sv-text-subtle)', textAlign: 'center', marginTop: 8 }}>
            Open Source · Developed by{' '}
            <a className="ext-footer-link" href="https://projuktilabs.tech/" target="_blank" rel="noreferrer">
              Projukti Labs
            </a>
          </div>
        </main>
        {toast && <div className="ext-toast"><Check size={12} /> {toast}</div>}
      </div>
    );
  }

  const genStrength = estimatePasswordStrength(genVal);

  return (
    <div className="ext-app">
      {/* HEADER */}
      <header className="ext-header">
        <div className="ext-brand">
          <div className="ext-logo"><ShieldCheck size={15} /></div>
          <div>
            <div className="ext-title">SyncVault</div>
            <div className="ext-subtitle">Local E2EE · {activeLogins.length} logins</div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          <button type="button" className="ext-btn ext-btn-icon" aria-label="Open side panel" title="Open side panel" onClick={() => void openSidePanelIfSupported().then((ok) => !ok && notify('Side panel unavailable here'))}>
            <PanelRightOpen size={14} />
          </button>
          <button type="button" className="ext-btn ext-btn-icon" aria-label="Toggle theme" onClick={() => void toggleTheme()}>
            {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
          </button>
          <button type="button" className="ext-btn ext-btn-icon" aria-label="Lock vault" title="Lock vault" onClick={handleLock}>
            <Lock size={14} />
          </button>
        </div>
      </header>

      {/* BODY */}
      <main className="ext-body">
        {/* VAULT TAB */}
        {tab === 'vault' && showAddLogin && (
          <form
            className="ext-card"
            onSubmit={(e) => {
              e.preventDefault();
              const now = new Date().toISOString();
              const item: LoginItem = {
                id: crypto.randomUUID(),
                type: 'login',
                title: draftLogin.title.trim() || extractDomainLabel(draftLogin.url) || 'Login',
                url: draftLogin.url.trim(),
                origin: normalizeOrigin(draftLogin.url),
                username: draftLogin.username.trim(),
                password: draftLogin.password,
                notes: draftLogin.notes.trim(),
                folderId: null,
                tags: [],
                favorite: false,
                createdAt: now,
                updatedAt: now,
                passwordChangedAt: now,
                lastUsedAt: null,
                customFields: [],
                passwordHistory: [],
                totp: null,
                version: 1,
                archived: false,
                deletedAt: null,
              };
              updateVault((v) => ({ ...v, logins: [item, ...v.logins] }));
              setDraftLogin({ title: '', url: '', username: '', password: '', notes: '' });
              setShowAddLogin(false);
              setSelectedId(item.id);
              notify('Login saved & encrypted');
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 13 }}>Add Login</strong>
              <button type="button" className="ext-btn" onClick={() => setShowAddLogin(false)}>Cancel</button>
            </div>
            <input className="ext-input" placeholder="Site name (e.g. GitHub)" value={draftLogin.title} onChange={(e) => setDraftLogin((p) => ({ ...p, title: e.target.value }))} required />
            <input className="ext-input" placeholder="https://example.com" value={draftLogin.url} onChange={(e) => setDraftLogin((p) => ({ ...p, url: e.target.value }))} />
            <input className="ext-input" placeholder="Username or email" value={draftLogin.username} onChange={(e) => setDraftLogin((p) => ({ ...p, username: e.target.value }))} />
            <div style={{ display: 'flex', gap: 6 }}>
              <input className="ext-input mono" placeholder="Password" value={draftLogin.password} onChange={(e) => setDraftLogin((p) => ({ ...p, password: e.target.value }))} required />
              <button
                type="button"
                className="ext-btn"
                title="Generate strong password"
                onClick={() =>
                  setDraftLogin((p) => ({
                    ...p,
                    password: generatePassword({ length: 20, uppercase: true, lowercase: true, digits: true, symbols: true, excludeAmbiguous: true }),
                  }))
                }
              >
                <Wand2 size={13} />
              </button>
            </div>
            <textarea className="ext-input" rows={2} placeholder="Notes (optional)" value={draftLogin.notes} onChange={(e) => setDraftLogin((p) => ({ ...p, notes: e.target.value }))} />
            <button type="submit" className="ext-btn ext-btn-primary">Save Encrypted</button>
          </form>
        )}

        {tab === 'vault' && !showAddLogin && selected && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <button type="button" className="ext-btn" onClick={() => { setSelectedId(null); setRevealPw(false); }}>
                <ArrowLeft size={13} /> Back
              </button>
              <button
                type="button"
                className="ext-btn ext-btn-danger ext-btn-icon"
                aria-label="Delete login"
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
                <Trash2 size={13} />
              </button>
            </div>

            <div className="ext-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <div className="ext-avatar" style={{ background: 'var(--sv-accent-soft)', color: 'var(--sv-accent)' }}>
                    {selected.title.slice(0, 1).toUpperCase()}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{selected.title}</div>
                    <div style={{ fontSize: 11, color: 'var(--sv-text-subtle)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {extractDomainLabel(selected.url || selected.origin)}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="ext-btn ext-btn-primary"
                  onClick={async () => {
                    const res = await fillActiveTabLogin(selected.username, selected.password);
                    notify(res.ok ? 'Filled login form' : (res.reason ?? 'Autofill unavailable'));
                  }}
                >
                  <Zap size={12} /> Fill
                </button>
              </div>

              <div className="ext-field">
                <div style={{ minWidth: 0 }}>
                  <div className="ext-field-label">Username</div>
                  <div className="ext-field-val">{selected.username || '—'}</div>
                </div>
                <button type="button" className="ext-btn ext-btn-icon" aria-label="Copy username" onClick={() => void copyText(selected.username, 'Username')}>
                  <Copy size={13} />
                </button>
              </div>

              <div className="ext-field">
                <div style={{ minWidth: 0 }}>
                  <div className="ext-field-label">Password</div>
                  <div className="ext-field-val mono">{revealPw ? selected.password : '••••••••••••••'}</div>
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button type="button" className="ext-btn ext-btn-icon" aria-label={revealPw ? 'Hide password' : 'Reveal password'} onClick={() => setRevealPw((v) => !v)}>
                    {revealPw ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                  <button type="button" className="ext-btn ext-btn-icon" aria-label="Copy password" onClick={() => void copyText(selected.password, 'Password')}>
                    <Copy size={13} />
                  </button>
                </div>
              </div>

              {selected.totp && totp && (
                <div className="ext-field" style={{ background: 'var(--sv-accent-soft)' }}>
                  <div>
                    <div className="ext-field-label" style={{ color: 'var(--sv-accent)' }}>2FA Code · {totp.left}s</div>
                    <div className="mono" style={{ fontSize: 17, fontWeight: 800, letterSpacing: '0.12em', color: 'var(--sv-accent)' }}>
                      {totp.code.slice(0, 3)} {totp.code.slice(3)}
                    </div>
                  </div>
                  <button type="button" className="ext-btn" onClick={() => void copyText(totp.code, '2FA code')}>
                    <Copy size={12} /> Copy
                  </button>
                </div>
              )}

              {selected.notes && (
                <div style={{ fontSize: 12, color: 'var(--sv-text-muted)', whiteSpace: 'pre-wrap' }}>{selected.notes}</div>
              )}

              {selected.passwordHistory.length > 0 && (
                <div style={{ borderTop: '1px solid var(--sv-border)', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4, color: 'var(--sv-text-subtle)' }}>
                    <History size={12} /> History ({selected.passwordHistory.length})
                  </div>
                  {selected.passwordHistory.slice(0, 3).map((h, i) => (
                    <div key={`${h.changedAt}-${i}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
                      <span style={{ color: 'var(--sv-text-muted)' }}>
                        {new Date(h.changedAt).toLocaleDateString()} · {h.source ?? 'edit'}
                      </span>
                      <button type="button" className="ext-btn" style={{ padding: '3px 7px', fontSize: 10.5 }} onClick={() => void copyText(h.password, 'Old password')}>
                        Copy old
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'vault' && !showAddLogin && !selected && (
          <>
            <div style={{ display: 'flex', gap: 6 }}>
              <div className="ext-search-wrap">
                <Search size={13} className="ext-search-icon" />
                <input
                  type="search"
                  className="ext-input ext-search-input"
                  placeholder="Search logins…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="ext-btn ext-btn-primary"
                onClick={async () => {
                  const t = await getActiveTabInfo();
                  if (t && /^https?:/i.test(t.url)) {
                    setDraftLogin({ title: extractDomainLabel(t.url), url: t.url, username: '', password: '', notes: '' });
                  }
                  setShowAddLogin(true);
                }}
              >
                <Plus size={13} /> Add
              </button>
            </div>

            {dupLogins.length > 0 && (
              <button
                type="button"
                className="ext-row"
                style={{ background: 'var(--sv-warning-soft)', borderColor: 'transparent', padding: '7px 10px' }}
                onClick={() => setTab('merge')}
              >
                <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--sv-warning)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <GitMerge size={13} /> {dupLogins.length} duplicate login group(s) ready to merge
                </span>
                <span className="ext-badge ext-badge-warning">Fix</span>
              </button>
            )}

            {filteredLogins.length === 0 ? (
              <div className="ext-card" style={{ textAlign: 'center', color: 'var(--sv-text-subtle)', padding: 24 }}>
                No logins yet. Click <strong>+ Add</strong> or import a CSV in <strong>More</strong>.
              </div>
            ) : (
              filteredLogins.map((item) => {
                const s = estimatePasswordStrength(item.password);
                return (
                  <button key={item.id} type="button" className="ext-row" onClick={() => setSelectedId(item.id)}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                      <div className="ext-avatar">{item.title.slice(0, 1).toUpperCase()}</div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.title}</span>
                          {item.favorite && <Star size={11} color="var(--sv-warning)" fill="var(--sv-warning)" />}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--sv-text-subtle)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {item.username || extractDomainLabel(item.url)}
                        </div>
                      </div>
                    </div>
                    <span className={`ext-badge ${s.score <= 1 ? 'ext-badge-danger' : s.score === 2 ? 'ext-badge-warning' : 'ext-badge-success'}`}>
                      {s.score <= 1 ? 'Weak' : s.score === 2 ? 'Fair' : 'Strong'}
                    </span>
                  </button>
                );
              })
            )}
          </>
        )}

        {/* MERGE TAB */}
        {tab === 'merge' && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: 13 }}>Merge &amp; Dedupe</strong>
              <select
                className="ext-input"
                style={{ width: 'auto', padding: '4px 8px', fontSize: 11.5 }}
                value={mergeStrategy}
                onChange={(e) => setMergeStrategy(e.target.value as LoginMergeStrategy)}
              >
                <option value="keep-newest">Keep newest</option>
                <option value="keep-stronger">Keep stronger</option>
                <option value="auto">Auto-merge</option>
              </select>
            </div>

            {dupLogins.length === 0 && dupBookmarks.length === 0 && (
              <div className="ext-card" style={{ textAlign: 'center', color: 'var(--sv-success)', padding: 20 }}>
                <Check size={18} style={{ margin: '0 auto' }} />
                <div style={{ fontWeight: 600 }}>Vault is clean — no duplicates found</div>
              </div>
            )}

            {dupLogins.map((g) => (
              <div key={g.id} className="ext-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.label}</div>
                    <span className="ext-badge ext-badge-warning">{g.items.length} logins · keeps old pw in history</span>
                  </div>
                  <button
                    type="button"
                    className="ext-btn ext-btn-primary"
                    onClick={() => {
                      const res = mergeLogins(g.items, { strategy: mergeStrategy });
                      const trashed = new Set(res.trashedIds);
                      const now = new Date().toISOString();
                      updateVault((v) => ({
                        ...v,
                        logins: v.logins.map((l) => (l.id === res.merged.id ? res.merged : trashed.has(l.id) ? { ...l, deletedAt: now } : l)),
                      }));
                      notify(`Merged ${g.items.length} logins safely`);
                    }}
                  >
                    <GitMerge size={12} /> Merge
                  </button>
                </div>
              </div>
            ))}

            {dupBookmarks.map((g) => (
              <div key={g.id} className="ext-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.canonicalUrl}</div>
                    <span className="ext-badge ext-badge-muted">{g.items.length} duplicate bookmarks</span>
                  </div>
                  <button
                    type="button"
                    className="ext-btn ext-btn-primary"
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
              </div>
            ))}
          </>
        )}

        {/* BOOKMARKS TAB */}
        {tab === 'bookmarks' && (
          <>
            <button
              type="button"
              className="ext-btn ext-btn-primary"
              onClick={async () => {
                const t = await getActiveTabInfo();
                if (!t || !/^https?:/i.test(t.url)) {
                  notify('Open a website tab to bookmark it');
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
                notify('Current tab bookmarked');
              }}
            >
              <Plus size={13} /> Save Current Tab
            </button>

            {activeBookmarks.map((b) => (
              <div key={b.id} className="ext-row" style={{ cursor: 'default' }}>
                <div style={{ minWidth: 0 }}>
                  <a href={b.url} target="_blank" rel="noreferrer" style={{ fontWeight: 600, color: 'var(--sv-accent)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 240 }}>{b.title}</span>
                    <ExternalLink size={11} />
                  </a>
                  <div style={{ fontSize: 10.5, color: 'var(--sv-text-subtle)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.url}</div>
                </div>
                <button
                  type="button"
                  className="ext-btn ext-btn-icon ext-btn-danger"
                  aria-label="Delete bookmark"
                  onClick={() => {
                    const now = new Date().toISOString();
                    updateVault((v) => ({
                      ...v,
                      bookmarks: v.bookmarks.map((x) => (x.id === b.id ? { ...x, deletedAt: now } : x)),
                    }));
                    notify('Bookmark removed');
                  }}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </>
        )}

        {/* GENERATOR TAB */}
        {tab === 'gen' && (
          <div className="ext-card">
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className={`ext-btn ${genMode === 'password' ? 'ext-btn-primary' : ''}`} style={{ flex: 1 }} onClick={() => setGenMode('password')}>
                Password
              </button>
              <button type="button" className={`ext-btn ${genMode === 'passphrase' ? 'ext-btn-primary' : ''}`} style={{ flex: 1 }} onClick={() => setGenMode('passphrase')}>
                Passphrase
              </button>
            </div>

            <div className="mono" style={{ background: 'var(--sv-muted)', padding: '12px', borderRadius: 8, fontSize: 14, fontWeight: 600, wordBreak: 'break-all' }}>
              {genVal}
            </div>

            <div className="ext-bar">
              <div
                className="ext-bar-fill"
                style={{
                  width: `${Math.min(100, (genStrength.score + 1) * 20)}%`,
                  background: genStrength.score >= 3 ? 'var(--sv-success)' : genStrength.score === 2 ? 'var(--sv-warning)' : 'var(--sv-danger)',
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: genStrength.score >= 3 ? 'var(--sv-success)' : 'var(--sv-warning)' }}>
                {genStrength.label} · {genStrength.entropyBits} bits
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="ext-btn" onClick={regenerate}><RefreshCw size={12} /> New</button>
                <button type="button" className="ext-btn ext-btn-primary" onClick={() => void copyText(genVal, 'Password')}><Copy size={12} /> Copy</button>
              </div>
            </div>

            {genMode === 'password' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                <label style={{ fontSize: 12 }}>
                  Length: <strong>{genLen}</strong>
                  <input type="range" min={10} max={48} value={genLen} onChange={(e) => setGenLen(Number(e.target.value))} style={{ width: '100%' }} />
                </label>
                <div style={{ display: 'flex', gap: 12, fontSize: 12 }}>
                  <label><input type="checkbox" checked={genUpper} onChange={(e) => setGenUpper(e.target.checked)} /> A-Z</label>
                  <label><input type="checkbox" checked={genDigits} onChange={(e) => setGenDigits(e.target.checked)} /> 0-9</label>
                  <label><input type="checkbox" checked={genSymbols} onChange={(e) => setGenSymbols(e.target.checked)} /> !@#</label>
                </div>
              </div>
            ) : (
              <label style={{ fontSize: 12, marginTop: 4 }}>
                Words: <strong>{genWords}</strong>
                <input type="range" min={4} max={9} value={genWords} onChange={(e) => setGenWords(Number(e.target.value))} style={{ width: '100%' }} />
              </label>
            )}
          </div>
        )}

        {/* MORE TAB (HEALTH + IMPORT/EXPORT + CREDITS) */}
        {tab === 'more' && (
          <>
            <div className="ext-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Activity size={14} color="var(--sv-accent)" /> Vault Health Score
                </strong>
                <span style={{ fontSize: 18, fontWeight: 800, color: health.score >= 80 ? 'var(--sv-success)' : health.score >= 55 ? 'var(--sv-warning)' : 'var(--sv-danger)' }}>
                  {health.score}/100
                </span>
              </div>
              <div className="ext-grid-2">
                <div className="ext-stat">
                  <div className="ext-stat-num" style={{ color: 'var(--sv-danger)' }}>{health.weakLogins.length}</div>
                  <div className="ext-stat-label">Weak passwords</div>
                </div>
                <div className="ext-stat">
                  <div className="ext-stat-num" style={{ color: 'var(--sv-warning)' }}>{health.duplicateGroups.length}</div>
                  <div className="ext-stat-label">Duplicate groups</div>
                </div>
              </div>
            </div>

            <div className="ext-card">
              <strong style={{ fontSize: 12.5 }}>Import &amp; Backup (Local Only)</strong>
              <label className="ext-btn" style={{ cursor: 'pointer' }}>
                <Upload size={13} /> Import Browser CSV
                <input
                  type="file"
                  accept=".csv,text/csv"
                  hidden
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const res = parsePasswordsCsv(await file.text());
                    updateVault((v) => ({ ...v, logins: [...res.items, ...v.logins] }));
                    notify(`Imported ${res.items.length} (${res.format})`);
                  }}
                />
              </label>
              <button
                type="button"
                className="ext-btn ext-btn-primary"
                onClick={async () => {
                  const backup = await createEncryptedBackup(vault, keys);
                  downloadFile('syncvault-backup.syncvault.json', JSON.stringify(backup, null, 2), 'application/json');
                  notify('Encrypted backup downloaded');
                }}
              >
                <Download size={13} /> Encrypted .syncvault Backup
              </button>
              <button
                type="button"
                className="ext-btn"
                onClick={() => {
                  downloadFile('syncvault-passwords-PLAINTEXT.csv', exportLoginsToCsv(vault.logins), 'text/csv');
                  notify('Plaintext CSV exported — delete after use');
                }}
              >
                <Download size={13} /> Export CSV (Plaintext)
              </button>
            </div>

            <div style={{ fontSize: 10.5, color: 'var(--sv-text-subtle)', textAlign: 'center', marginTop: 'auto', paddingTop: 6 }}>
              SyncVault v0.1.0 · Open Source (Apache-2.0)
              <br />
              Developed by{' '}
              <a className="ext-footer-link" href="https://projuktilabs.tech/" target="_blank" rel="noreferrer">
                Projukti Labs
              </a>
            </div>
          </>
        )}
      </main>

      {/* BOTTOM NAVIGATION */}
      <nav className="ext-tabs" aria-label="Extension navigation">
        <button type="button" className={`ext-tab ${tab === 'vault' ? 'active' : ''}`} onClick={() => setTab('vault')}>
          <KeyRound size={15} />
          <span>Vault</span>
        </button>
        <button type="button" className={`ext-tab ${tab === 'merge' ? 'active' : ''}`} onClick={() => setTab('merge')}>
          <GitMerge size={15} />
          <span>Merge</span>
          {dupCount > 0 && <span className="ext-tab-dot">{dupCount}</span>}
        </button>
        <button type="button" className={`ext-tab ${tab === 'bookmarks' ? 'active' : ''}`} onClick={() => setTab('bookmarks')}>
          <BookmarkIcon size={15} />
          <span>Marks</span>
        </button>
        <button type="button" className={`ext-tab ${tab === 'gen' ? 'active' : ''}`} onClick={() => setTab('gen')}>
          <RefreshCw size={15} />
          <span>Gen</span>
        </button>
        <button type="button" className={`ext-tab ${tab === 'more' ? 'active' : ''}`} onClick={() => setTab('more')}>
          <Activity size={15} />
          <span>More</span>
        </button>
      </nav>

      {toast && <div className="ext-toast" role="status"><Check size={12} /> {toast}</div>}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<PopupApp />);
