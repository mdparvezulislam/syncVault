const BLOCKED_SCHEMES = new Set([
  'javascript:',
  'data:',
  'file:',
  'chrome:',
  'chrome-extension:',
  'moz-extension:',
  'edge:',
  'brave:',
  'about:',
  'view-source:',
  'blob:',
  'vbscript:',
]);

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'fbclid',
  'gclid',
  'mc_eid',
  'mc_cid',
  'ref',
]);

export function parseSafeUrl(rawUrl: string): URL | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (BLOCKED_SCHEMES.has(parsed.protocol.toLowerCase())) {
      return null;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function normalizeOrigin(rawUrl: string): string {
  const parsed = parseSafeUrl(rawUrl);
  if (!parsed) return '';
  return parsed.origin.toLowerCase();
}

export function extractDomainLabel(rawUrl: string): string {
  const parsed = parseSafeUrl(rawUrl);
  if (!parsed) return rawUrl.trim();
  return parsed.hostname.replace(/^www\./i, '').toLowerCase();
}

export function isInsecureHttpUrl(rawUrl: string): boolean {
  const parsed = parseSafeUrl(rawUrl);
  return parsed?.protocol === 'http:';
}

export function isSafeForAutofill(
  pageUrl: string,
  options?: { allowHttp?: boolean },
): boolean {
  const parsed = parseSafeUrl(pageUrl);
  if (!parsed) return false;
  if (parsed.protocol === 'https:') return true;
  if (parsed.protocol === 'http:' && options?.allowHttp) return true;
  // Allow localhost development pages only when explicitly http
  if (
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
  ) {
    return Boolean(options?.allowHttp);
  }
  return false;
}

/**
 * Conservative origin matcher:
 * - Exact origin match by default (protocol + hostname + port).
 * - Optional subdomain match only on matching registrable host suffix with dot boundary.
 * - Never matches lookalike domains (e.g., evil-example.com vs example.com).
 */
export function originsMatch(
  storedUrl: string,
  pageUrl: string,
  options?: { allowSubdomains?: boolean; allowHttpUpgrade?: boolean },
): boolean {
  const stored = parseSafeUrl(storedUrl);
  const page = parseSafeUrl(pageUrl);
  if (!stored || !page) return false;

  // Guard against punycode / non-ASCII mismatch tricks by comparing exact ASCII hostnames
  const storedHost = stored.hostname.toLowerCase();
  const pageHost = page.hostname.toLowerCase();

  if (!options?.allowHttpUpgrade && stored.protocol !== page.protocol) {
    // Allow matching an http:// saved login on an https:// page (safe upgrade), never downgrade
    if (!(stored.protocol === 'http:' && page.protocol === 'https:')) {
      return false;
    }
  }

  if (stored.port !== page.port) return false;
  if (storedHost === pageHost) return true;

  if (options?.allowSubdomains) {
    const cleanStored = storedHost.replace(/^www\./, '');
    if (pageHost.endsWith(`.${cleanStored}`)) return true;
  }

  return false;
}

/**
 * Canonicalizes a bookmark URL for deduplication:
 * - Lowercases scheme & hostname
 * - Strips default ports and trailing slash (except root path)
 * - Strips common tracking query params (utm_*, fbclid, gclid)
 * - Sorts remaining query params
 */
export function canonicalizeBookmarkUrl(rawUrl: string): string {
  const parsed = parseSafeUrl(rawUrl);
  if (!parsed) return rawUrl.trim().toLowerCase();

  parsed.hostname = parsed.hostname.toLowerCase();
  if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
    parsed.pathname = parsed.pathname.replace(/\/+$/, '');
  }

  const kept: Array<[string, string]> = [];
  parsed.searchParams.forEach((value, key) => {
    if (!TRACKING_PARAMS.has(key.toLowerCase())) {
      kept.push([key, value]);
    }
  });
  kept.sort(([a], [b]) => a.localeCompare(b));
  parsed.search = '';
  for (const [k, v] of kept) {
    parsed.searchParams.append(k, v);
  }
  parsed.hash = '';
  return parsed.toString();
}
