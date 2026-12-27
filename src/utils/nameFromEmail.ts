const GENERIC_EMAIL_LOCALS = new Set([
  'info',
  'admin',
  'administrator',
  'contact',
  'hello',
  'hi',
  'support',
  'help',
  'team',
  'office',
  'sales',
  'mail',
  'email',
  'noreply',
  'no-reply',
  'test',
  'user',
  'account',
  'bob',
  'home',
  'household',
  'family',
]);

function capitalizeWord(word: string): string {
  const lower = word.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/**
 * Extracts a clean display/first name from an explicit user displayName if valid.
 * Returns null if displayName is empty, generic, or looks like an email address.
 */
export function extractNameFromDisplayName(displayName?: string | null): string | null {
  const trimmed = (displayName ?? '').trim();
  if (!trimmed || trimmed.includes('@') || trimmed.toLowerCase() === 'you') {
    return null;
  }
  const firstToken = trimmed.split(/\s+/)[0]?.replace(/[^a-zA-ZÀ-ÖØ-öø-ÿ'-]/g, '') ?? '';
  if (firstToken.length >= 2) {
    return capitalizeWord(firstToken).slice(0, 60);
  }
  return null;
}

/**
 * Recognizes a clear, unambiguous first name from an email address without AI.
 * Returns null when the local-part is ambiguous (e.g. digits, initial+surname,
 * concatenated words, or generic prefixes) so Bob's AI can be consulted.
 */
export function extractClearNameFromEmail(email?: string | null): string | null {
  const raw = (email ?? '').trim();
  const atIdx = raw.indexOf('@');
  if (atIdx <= 0) return null;

  const local = raw.slice(0, atIdx).split('+')[0]?.trim() ?? '';
  if (!local || GENERIC_EMAIL_LOCALS.has(local.toLowerCase())) {
    return null;
  }

  // If local part has digits, it may be a handle or birth year -> let AI refine if available
  if (/\d/.test(local)) {
    return null;
  }

  // Separator-based (e.g. gabriel.martin, anna_meier, jean-luc)
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    const first = parts[0];
    // Require >= 3 alpha chars for first token so initials like "g.martin" go to AI
    if (/^[a-zA-ZÀ-ÖØ-öø-ÿ]{3,30}$/.test(first) && !GENERIC_EMAIL_LOCALS.has(first.toLowerCase())) {
      return capitalizeWord(first);
    }
    return null;
  }

  // Single-token without separators (e.g. gmartin vs gabriel) -> let AI decide if needed
  return null;
}

/**
 * Deterministic fallback when Bob's AI is unavailable or offline.
 */
export function fallbackNameFromEmail(
  email?: string | null,
  displayName?: string | null
): string {
  const fromDisplay = extractNameFromDisplayName(displayName);
  if (fromDisplay) return fromDisplay;

  const clearFromEmail = extractClearNameFromEmail(email);
  if (clearFromEmail) return clearFromEmail;

  const raw = (email ?? '').trim();
  const atIdx = raw.indexOf('@');
  const local = (atIdx > 0 ? raw.slice(0, atIdx) : raw).split('+')[0] ?? '';

  // Strip trailing digits and split on separators
  const tokens = local
    .split(/[._-]+/)
    .map((t) => t.replace(/[^a-zA-ZÀ-ÖØ-öø-ÿ]/g, ''))
    .filter(Boolean);

  for (const token of tokens) {
    if (token.length >= 2 && !GENERIC_EMAIL_LOCALS.has(token.toLowerCase())) {
      return capitalizeWord(token).slice(0, 60);
    }
  }

  // If first token was a single initial and second token exists (e.g. g.martin@)
  if (tokens.length >= 2 && tokens[0].length === 1 && tokens[1].length >= 2) {
    return `${tokens[0].toUpperCase()}. ${capitalizeWord(tokens[1])}`.slice(0, 60);
  }

  return 'You';
}

/**
 * Sanitizes an AI-suggested name into a safe, non-empty member name.
 */
export function sanitizeInferredName(candidate: string | null | undefined, fallback: string): string {
  const cleaned = (candidate ?? '')
    .replace(/[\r\n"`]/g, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 3)
    .join(' ')
    .slice(0, 60);

  if (!cleaned || cleaned.includes('@')) {
    return fallback;
  }
  return cleaned;
}
