import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Copy, KeyRound, Lock, ShieldCheck, Check } from 'lucide-react';
import { generatePassword, estimatePasswordStrength } from '@syncvault/core';

function PopupApp() {
  const [generated, setGenerated] = useState(() =>
    generatePassword({
      length: 20,
      uppercase: true,
      lowercase: true,
      digits: true,
      symbols: true,
      excludeAmbiguous: true,
    }),
  );
  const [copied, setCopied] = useState(false);

  const strength = estimatePasswordStrength(generated);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(generated);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be blocked in some contexts
    }
  };

  return (
    <main style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div
            style={{
              width: 28,
              height: 28,
              borderRadius: 8,
              background: '#0F766E',
              color: '#fff',
              display: 'grid',
              placeItems: 'center',
            }}
          >
            <ShieldCheck size={16} />
          </div>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, letterSpacing: '-0.02em' }}>SyncVault</div>
            <div style={{ fontSize: 11, color: '#64748B' }}>Local-first E2EE Vault</div>
          </div>
        </div>
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            fontSize: 11,
            fontWeight: 600,
            color: '#047857',
            background: '#D1FAE5',
            padding: '4px 8px',
            borderRadius: 9999,
          }}
        >
          <Lock size={12} /> MV3 Ready
        </span>
      </header>

      <section
        style={{
          background: '#FFFFFF',
          border: '1px solid #E2E8F0',
          borderRadius: 12,
          padding: 14,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600 }}>
          <KeyRound size={14} color="#0F766E" />
          Quick Password Generator
        </div>
        <code
          style={{
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
            fontSize: 13,
            background: '#F1F5F9',
            padding: '10px 12px',
            borderRadius: 8,
            wordBreak: 'break-all',
            color: '#0F172A',
          }}
        >
          {generated}
        </code>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: '#047857', fontWeight: 600 }}>
            {strength.label} ({strength.entropyBits} bits)
          </span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              onClick={() =>
                setGenerated(
                  generatePassword({
                    length: 20,
                    uppercase: true,
                    lowercase: true,
                    digits: true,
                    symbols: true,
                    excludeAmbiguous: true,
                  }),
                )
              }
              style={{
                border: '1px solid #CBD5E1',
                background: '#FFFFFF',
                color: '#0F172A',
                borderRadius: 6,
                padding: '6px 10px',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Regenerate
            </button>
            <button
              type="button"
              onClick={handleCopy}
              style={{
                border: 'none',
                background: '#0F766E',
                color: '#FFFFFF',
                borderRadius: 6,
                padding: '6px 10px',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      </section>

      <section
        style={{
          fontSize: 12,
          color: '#475569',
          lineHeight: 1.5,
          background: '#FFFFFF',
          border: '1px solid #E2E8F0',
          borderRadius: 12,
          padding: 12,
        }}
      >
        Least-privilege MV3 extension built for Chrome &amp; Brave. No broad host permissions are
        requested on install. Use the SyncVault Web Vault for full vault management, Password Merge
        Wizard, Bookmarks, Health Audit, QR Pairing, and encrypted backups.
      </section>

      <footer
        style={{
          fontSize: 11,
          color: '#64748B',
          textAlign: 'center',
          paddingTop: 2,
        }}
      >
        Open Source · Developed by <strong style={{ color: '#0F172A' }}>Porjukti Labs</strong>
      </footer>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<PopupApp />);
