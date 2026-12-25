export interface PasswordValidationResult {
  ok: boolean;
  error?: string;
}

export interface MemberPasswordDigest {
  salt: string;
  hash: string;
}

const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function validateMemberPassword(
  password: string,
  confirmPassword?: string
): PasswordValidationResult {
  if (password.length < 4) {
    return {
      ok: false,
      error: 'Password must be at least 4 characters long.',
    };
  }
  if (password.length > 64) {
    return {
      ok: false,
      error: 'Password must be 64 characters or fewer.',
    };
  }
  if (confirmPassword !== undefined && password !== confirmPassword) {
    return {
      ok: false,
      error: 'Passwords do not match.',
    };
  }
  return { ok: true };
}

async function derivePbkdf2Hex(password: string, saltHex: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API is unavailable in this environment.');
  }
  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const saltBytes = hexToBytes(saltHex);
  const derivedBits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes.buffer as ArrayBuffer,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(derivedBits));
}

export async function hashMemberPassword(
  password: string
): Promise<MemberPasswordDigest> {
  const saltBytes = new Uint8Array(SALT_BYTES);
  globalThis.crypto.getRandomValues(saltBytes);
  const salt = bytesToHex(saltBytes);
  const hash = await derivePbkdf2Hex(password, salt);
  return { salt, hash };
}

export async function verifyMemberPassword(
  candidate: string,
  salt?: string,
  expectedHash?: string
): Promise<boolean> {
  if (!candidate || !salt || !expectedHash) return false;
  try {
    const derived = await derivePbkdf2Hex(candidate, salt);
    return constantTimeEqual(derived, expectedHash);
  } catch {
    return false;
  }
}
