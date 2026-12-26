const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const DIGITS = '0123456789';
const SYMBOLS = '!@#$%^&*()-_=+[]{}:;,.?';
const AMBIGUOUS = new Set(['0', 'O', 'o', '1', 'l', 'I', '|']);

const PASSPHRASE_WORDS = [
  'amber', 'anchor', 'atlas', 'autumn', 'beacon', 'birch', 'breeze', 'bridge',
  'canyon', 'cedar', 'cinder', 'cipher', 'cliff', 'cloud', 'clover', 'cobalt',
  'comet', 'copper', 'coral', 'crane', 'crest', 'crimson', 'crystal', 'dawn',
  'delta', 'drift', 'ember', 'falcon', 'fern', 'fjord', 'flint', 'flora',
  'forest', 'frost', 'garden', 'glacier', 'granite', 'grove', 'harbor', 'haven',
  'hazel', 'horizon', 'indigo', 'island', 'ivory', 'jasper', 'juniper', 'kelp',
  'lagoon', 'lantern', 'larch', 'laurel', 'linen', 'lotus', 'maple', 'marble',
  'meadow', 'mesa', 'mist', 'monarch', 'mosaic', 'moss', 'nectar', 'nova',
  'oak', 'oasis', 'ocean', 'olive', 'onyx', 'orbit', 'orchid', 'osprey',
  'otter', 'pebble', 'pine', 'planet', 'plume', 'polar', 'prairie', 'prism',
  'quartz', 'quill', 'raven', 'reef', 'ridge', 'ripple', 'river', 'robin',
  'saffron', 'sage', 'sand', 'sierra', 'silver', 'slate', 'solstice', 'sparrow',
  'spruce', 'star', 'stone', 'stream', 'summit', 'sun', 'swift', 'thistle',
  'timber', 'topaz', 'trail', 'tulip', 'umber', 'valley', 'velvet', 'verge',
  'violet', 'walnut', 'wave', 'willow', 'wind', 'winter', 'wren', 'zenith',
];

export interface PasswordGeneratorOptions {
  length: number;
  uppercase: boolean;
  lowercase: boolean;
  digits: boolean;
  symbols: boolean;
  excludeAmbiguous: boolean;
}

export interface PassphraseOptions {
  words: number;
  separator: string;
  capitalize: boolean;
  includeNumber: boolean;
}

export interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Very Weak' | 'Weak' | 'Fair' | 'Strong' | 'Very Strong';
  entropyBits: number;
  feedback: string[];
}

function getCrypto(): Crypto {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    return globalThis.crypto;
  }
  throw new Error('CSPRNG (crypto.getRandomValues) is unavailable in this environment');
}

/**
 * Unbiased random integer in [0, max) using rejection sampling over crypto.getRandomValues.
 */
export function secureRandomInt(max: number): number {
  if (!Number.isInteger(max) || max <= 0) {
    throw new Error('max must be a positive integer');
  }
  const c = getCrypto();
  const range = 0x1_0000_0000;
  const limit = range - (range % max);
  const buf = new Uint32Array(1);
  while (true) {
    c.getRandomValues(buf);
    const val = buf[0] ?? 0;
    if (val < limit) {
      return val % max;
    }
  }
}

function filterAmbiguous(chars: string, exclude: boolean): string {
  if (!exclude) return chars;
  return [...chars].filter((ch) => !AMBIGUOUS.has(ch)).join('');
}

export function generatePassword(options: PasswordGeneratorOptions): string {
  const length = Math.max(8, Math.min(128, Math.floor(options.length)));
  const pools: string[] = [];
  if (options.uppercase) pools.push(filterAmbiguous(UPPER, options.excludeAmbiguous));
  if (options.lowercase) pools.push(filterAmbiguous(LOWER, options.excludeAmbiguous));
  if (options.digits) pools.push(filterAmbiguous(DIGITS, options.excludeAmbiguous));
  if (options.symbols) pools.push(filterAmbiguous(SYMBOLS, options.excludeAmbiguous));

  const validPools = pools.filter((p) => p.length > 0);
  if (validPools.length === 0) {
    throw new Error('Select at least one character set');
  }

  const allChars = validPools.join('');
  const result: string[] = [];

  // Guarantee at least one character from each selected pool
  for (const pool of validPools) {
    if (result.length < length) {
      result.push(pool[secureRandomInt(pool.length)]!);
    }
  }
  while (result.length < length) {
    result.push(allChars[secureRandomInt(allChars.length)]!);
  }

  // Fisher-Yates shuffle using CSPRNG
  for (let i = result.length - 1; i > 0; i--) {
    const j = secureRandomInt(i + 1);
    const tmp = result[i]!;
    result[i] = result[j]!;
    result[j] = tmp;
  }

  return result.join('');
}

export function generatePassphrase(options: PassphraseOptions): string {
  const count = Math.max(3, Math.min(12, Math.floor(options.words)));
  const words: string[] = [];
  for (let i = 0; i < count; i++) {
    let w = PASSPHRASE_WORDS[secureRandomInt(PASSPHRASE_WORDS.length)]!;
    if (options.capitalize) {
      w = w.charAt(0).toUpperCase() + w.slice(1);
    }
    words.push(w);
  }
  if (options.includeNumber) {
    const idx = secureRandomInt(words.length);
    words[idx] = `${words[idx]}${secureRandomInt(90) + 10}`;
  }
  return words.join(options.separator);
}

const COMMON_WEAK_PASSWORDS = new Set([
  'password', 'password1', 'password123', '123456', '12345678', '123456789',
  'qwerty', 'abc123', 'letmein', 'welcome', 'admin', 'iloveyou', 'monkey',
  'dragon', 'master', 'sunshine', 'princess', 'football', 'shadow',
]);

export function estimatePasswordStrength(password: string): PasswordStrength {
  const feedback: string[] = [];
  if (!password) {
    return { score: 0, label: 'Very Weak', entropyBits: 0, feedback: ['Password is empty'] };
  }

  const lower = password.toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(lower)) {
    return {
      score: 0,
      label: 'Very Weak',
      entropyBits: 8,
      feedback: ['This is a commonly guessed password'],
    };
  }

  let pool = 0;
  if (/[a-z]/.test(password)) pool += 26;
  if (/[A-Z]/.test(password)) pool += 26;
  if (/[0-9]/.test(password)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(password)) pool += 32;
  if (pool === 0) pool = 10;

  let entropy = password.length * Math.log2(pool);

  // Penalize repeated characters / simple sequences
  if (/(.)\1{2,}/.test(password)) {
    entropy -= 10;
    feedback.push('Avoid repeating the same character');
  }
  if (/(012|123|234|345|456|567|678|789|abc|bcd|cde|qwerty)/i.test(password)) {
    entropy -= 10;
    feedback.push('Avoid simple keyboard or number sequences');
  }
  if (password.length < 10) {
    feedback.push('Use at least 12 characters');
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password)) {
    feedback.push('Mix uppercase and lowercase letters');
  }
  if (!/[0-9]/.test(password) && !/[^a-zA-Z0-9]/.test(password)) {
    feedback.push('Add numbers or symbols');
  }

  entropy = Math.max(0, Math.round(entropy));

  let score: 0 | 1 | 2 | 3 | 4;
  let label: PasswordStrength['label'];
  if (entropy < 35) {
    score = 0;
    label = 'Very Weak';
  } else if (entropy < 50) {
    score = 1;
    label = 'Weak';
  } else if (entropy < 68) {
    score = 2;
    label = 'Fair';
  } else if (entropy < 90) {
    score = 3;
    label = 'Strong';
  } else {
    score = 4;
    label = 'Very Strong';
  }

  return { score, label, entropyBits: entropy, feedback };
}
