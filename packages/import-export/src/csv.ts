import {
  extractDomainLabel,
  normalizeOrigin,
  type LoginItem,
} from '@syncvault/core';
import { parseOtpAuthUri } from '@syncvault/crypto-web';

export type CsvFormat =
  | 'chrome'
  | 'firefox'
  | 'bitwarden'
  | '1password'
  | 'keepass'
  | 'generic';

export interface CsvColumnMapping {
  title: number;
  url: number;
  username: number;
  password: number;
  notes: number;
  totp: number;
  folder: number;
}

export interface CsvParseResult {
  format: CsvFormat;
  headers: string[];
  mapping: CsvColumnMapping;
  items: LoginItem[];
  skippedRows: Array<{ rowNumber: number; reason: string }>;
}

/**
 * RFC-4180 compliant CSV parser handling quoted commas, escaped quotes, and CRLF/LF newlines.
 */
export function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const text = csvText.replace(/^\uFEFF/, ''); // Strip UTF-8 BOM

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

export function detectCsvFormat(headers: string[]): CsvFormat {
  const norm = headers.map((h) => h.trim().toLowerCase());
  if (norm.includes('login_uri') && norm.includes('login_username') && norm.includes('login_password')) {
    return 'bitwarden';
  }
  if (norm.includes('httpRealm'.toLowerCase()) || norm.includes('formactionorigin')) {
    return 'firefox';
  }
  if (norm.includes('name') && norm.includes('url') && norm.includes('username') && norm.includes('password')) {
    return 'chrome';
  }
  if (norm.includes('title') && norm.includes('website') && norm.includes('username')) {
    return '1password';
  }
  if (norm.includes('account') && norm.includes('login name') && norm.includes('web site')) {
    return 'keepass';
  }
  return 'generic';
}

export function autoMapColumns(headers: string[]): CsvColumnMapping {
  const norm = headers.map((h) => h.trim().toLowerCase());
  const find = (...candidates: string[]) =>
    norm.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  return {
    title: find('name', 'title', 'account', 'label'),
    url: find('login_uri', 'url', 'website', 'web site', 'origin', 'site'),
    username: find('login_username', 'username', 'user', 'email', 'login name', 'login'),
    password: find('login_password', 'password', 'pass'),
    notes: find('notes', 'note', 'comment', 'comments'),
    totp: find('login_totp', 'totp', 'otp', '2fa', 'one-time password'),
    folder: find('folder', 'group'),
  };
}

export function parsePasswordsCsv(
  csvText: string,
  overrideMapping?: Partial<CsvColumnMapping>,
): CsvParseResult {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    return {
      format: 'generic',
      headers: rows[0] ?? [],
      mapping: { title: -1, url: -1, username: -1, password: -1, notes: -1, totp: -1, folder: -1 },
      items: [],
      skippedRows: [],
    };
  }

  const headers = rows[0]!;
  const format = detectCsvFormat(headers);
  const mapping: CsvColumnMapping = { ...autoMapColumns(headers), ...overrideMapping };
  const now = new Date().toISOString();
  const items: LoginItem[] = [];
  const skippedRows: Array<{ rowNumber: number; reason: string }> = [];

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i]!;
    const get = (idx: number) => (idx >= 0 ? (r[idx] ?? '').trim() : '');

    const rawUrl = get(mapping.url);
    const username = get(mapping.username);
    const password = mapping.password >= 0 ? (r[mapping.password] ?? '') : '';
    const notes = get(mapping.notes);
    const rawTotp = get(mapping.totp);
    const rawTitle = get(mapping.title);

    if (!rawUrl && !username && !password) {
      skippedRows.push({ rowNumber: i + 1, reason: 'Empty login row' });
      continue;
    }

    const title = rawTitle || extractDomainLabel(rawUrl) || username || 'Imported Login';
    const totp = rawTotp
      ? rawTotp.startsWith('otpauth://')
        ? parseOtpAuthUri(rawTotp)
        : rawTotp.replace(/\s+/g, '').length >= 8
          ? {
              secret: rawTotp.toUpperCase().replace(/\s+/g, ''),
              algorithm: 'SHA-1' as const,
              digits: 6 as const,
              period: 30,
            }
          : null
      : null;

    items.push({
      id: crypto.randomUUID(),
      type: 'login',
      title,
      url: rawUrl,
      origin: normalizeOrigin(rawUrl),
      username,
      password,
      notes,
      folderId: null,
      tags: ['imported'],
      favorite: false,
      createdAt: now,
      updatedAt: now,
      passwordChangedAt: now,
      lastUsedAt: null,
      customFields: [],
      passwordHistory: [],
      totp,
      version: 1,
      archived: false,
      deletedAt: null,
    });
  }

  return { format, headers, mapping, items, skippedRows };
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function exportLoginsToCsv(logins: LoginItem[]): string {
  const active = logins.filter((l) => !l.deletedAt);
  const header = ['name', 'url', 'username', 'password', 'note', 'totp'];
  const lines = [header.join(',')];
  for (const item of active) {
    lines.push(
      [
        item.title,
        item.url,
        item.username,
        item.password,
        item.notes,
        item.totp ? `otpauth://totp/${encodeURIComponent(item.title)}?secret=${item.totp.secret}` : '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return lines.join('\r\n');
}
