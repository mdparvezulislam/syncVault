# SyncVault Design System (`DESIGN.md`)

> Aesthetic direction: **Calm, trustworthy, precision utility** — light-first with full dark and system themes. High-legibility typography, crisp 1px borders, restrained surface elevation, and clear security state signifiers.

## Core Design Principles
- **Zero visual noise**: No purple/pink AI gradients, no heavy glassmorphism, no floating decorative blobs, no emoji feature icons.
- **Clarity over cleverness**: Every locked/unlocked, synced/offline, weak/strong, and duplicate/conflict state uses unambiguous text + subtle semantic color + crisp Lucide icon.
- **Compact yet breathable**: Optimized for both 380px browser extension popups, 420px side panels, and full 1280px–1920px desktop web vaults.
- **Accessible by default**: WCAG 2.1 AA contrast (≥ 4.5:1 body text), visible `:focus-visible` rings, ≥ 44px touch targets on mobile controls, `prefers-reduced-motion` support.

## Color Tokens (Semantic CSS Variables)

### Light Theme (Default)
| Token | Value | Usage |
| --- | --- | --- |
| `--sv-bg` | `#F8FAFC` | App canvas background |
| `--sv-surface` | `#FFFFFF` | Cards, panels, inputs, dialogs |
| `--sv-surface-muted` | `#F1F5F9` | Sidebar, hover rows, subtle wells |
| `--sv-border` | `#E2E8F0` | Hairline dividers and card borders |
| `--sv-border-strong` | `#CBD5E1` | Input borders and active separators |
| `--sv-text` | `#0F172A` | Primary headings and body copy |
| `--sv-text-muted` | `#475569` | Secondary metadata, usernames, URLs |
| `--sv-text-subtle` | `#64748B` | Captions, timestamps, placeholders |
| `--sv-accent` | `#0F766E` | Trustworthy deep teal primary actions & focus |
| `--sv-accent-hover` | `#0D9488` | Hover state for primary actions |
| `--sv-accent-soft` | `#CCFBF1` | Selected nav pill, soft highlight bg |
| `--sv-accent-fg` | `#FFFFFF` | Text on `--sv-accent` |
| `--sv-danger` | `#DC2626` | Destructive actions, weak/breached warnings |
| `--sv-danger-soft` | `#FEE2E2` | Danger alert background |
| `--sv-warning` | `#B45309` | Reused/old password, offline, pending conflict |
| `--sv-warning-soft` | `#FEF3C7` | Warning alert background |
| `--sv-success` | `#047857` | Synced, strong password, verified pairing |
| `--sv-success-soft` | `#D1FAE5` | Success badge background |

### Dark Theme (`[data-theme="dark"]` / `prefers-color-scheme: dark`)
| Token | Value |
| --- | --- |
| `--sv-bg` | `#0B1120` |
| `--sv-surface` | `#111827` |
| `--sv-surface-muted` | `#1E293B` |
| `--sv-border` | `#1E293B` |
| `--sv-border-strong` | `#334155` |
| `--sv-text` | `#F8FAFC` |
| `--sv-text-muted` | `#CBD5E1` |
| `--sv-text-subtle` | `#94A3B8` |
| `--sv-accent` | `#14B8A6` |
| `--sv-accent-hover` | `#2DD4BF` |
| `--sv-accent-soft` | `#134E4A` |
| `--sv-accent-fg` | `#042F2E` |
| `--sv-danger` | `#F87171` |
| `--sv-danger-soft` | `#450A0A` |
| `--sv-warning` | `#FBBF24` |
| `--sv-warning-soft` | `#451A03` |
| `--sv-success` | `#34D399` |
| `--sv-success-soft` | `#064E3B` |

## Typography
- **UI Sans**: `Inter`, `system-ui`, `-apple-system`, `Segoe UI`, `sans-serif`
- **Monospace (Passwords, TOTP, Recovery Keys, SAS codes)**: `JetBrains Mono`, `ui-monospace`, `SFMono-Regular`, `Menlo`, `monospace`
- Scale: `12px` caption, `13px` dense metadata, `14px` body/controls, `16px` section title, `20px` view title, `28px` lock/onboarding headline (tight tracking `-0.02em`).

## Layout & Spacing
- 4px base grid (`4, 8, 12, 16, 20, 24, 32, 48px`).
- Border radius: `6px` badges/inputs, `8px` buttons/rows, `12px` cards/modals, `9999px` pills/avatars.
- Elevation: flat `1px solid var(--sv-border)` for resting surfaces; subtle `--sv-shadow-lg` only for modals, popovers, and floating save prompts.
- Extension Popup: `380px × 560px`.
- Web Vault: 3-pane desktop (`220px` sidebar + `340px` list + flexible detail), collapsing cleanly to single-pane stacked navigation on mobile (`320px–768px`).

## Interaction & State Standards
- Every async or mutating action shows immediate optimistic feedback or clear loading state.
- Every password field masks by default with explicit reveal/hide toggle and accessible `aria-label`.
- Clipboard copy shows a non-blocking toast with auto-clear countdown indicator.
- Password Merge view highlights differing fields side-by-side with clear radio selection and automatic history preservation note.
