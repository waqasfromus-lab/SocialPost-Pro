import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 2000;

export type SocialProvider = 'facebook' | 'instagram' | 'tiktok';

interface PendingStateEntry {
  nonceHash: string;
  provider: SocialProvider;
  codeVerifier?: string;
  expiresAt: number;
}

export interface StoredMetaAccount {
  id: string;
  platform: SocialProvider;
  externalId: string;
  name: string;
  username: string;
  avatarUrl: string;
  canPublish: boolean;
  status: 'connected' | 'expired' | 'revoked';
  tokenExpiresAt: string;
  pageId: string;
  encryptedAccessToken: string;
  iv: string;
  authTag: string;
}

export interface SessionRecord {
  id: string;
  encryptedUserToken: string;
  userTokenIv: string;
  userTokenTag: string;
  metaUserName: string;
  accounts: StoredMetaAccount[];
  availableAccounts?: StoredMetaAccount[];
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __spOAuthStates?: Map<string, PendingStateEntry>;
  __spOAuthSessions?: Map<string, SessionRecord>;
  __spTokenEncKey?: Buffer;
};

const pendingStates = (globalStore.__spOAuthStates ??= new Map());
const sessions = (globalStore.__spOAuthSessions ??= new Map());

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'socialpost_session';

function getEncryptionKey(): Buffer {
  if (globalStore.__spTokenEncKey) return globalStore.__spTokenEncKey;
  const raw = process.env['TOKEN_ENCRYPTION_KEY'];
  if (raw && raw.trim().length >= 16) {
    globalStore.__spTokenEncKey = crypto.createHash('sha256').update(raw.trim(), 'utf8').digest();
  } else {
    globalStore.__spTokenEncKey = crypto.randomBytes(32);
  }
  return globalStore.__spTokenEncKey;
}

export function encryptSecret(plaintext: string): { ciphertext: string; iv: string; authTag: string } {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
  };
}

export function decryptSecret(ciphertext: string, ivB64: string, authTagB64: string): string {
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(authTagB64, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ciphertext, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  try {
    return new URL(getAppUrl()).origin;
  } catch {
    return 'http://localhost:3000';
  }
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  return originHeader === getExpectedOrigin();
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

export function getMetaGraphVersion(): string {
  const raw = (process.env['META_GRAPH_VERSION'] || 'v21.0').trim();
  return /^v\d+\.\d+$/.test(raw) ? raw : 'v21.0';
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createOAuthState(
  provider: SocialProvider,
  codeVerifier?: string,
): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    provider,
    codeVerifier,
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): { valid: boolean; provider: SocialProvider; codeVerifier?: string } {
  if (!incomingState || !cookieNonce) return { valid: false, provider: 'facebook' };
  const entry = pendingStates.get(incomingState);
  if (!entry) return { valid: false, provider: 'facebook' };
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return { valid: false, provider: 'facebook' };

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  const ok = expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);
  return { valid: ok, provider: entry.provider, codeVerifier: entry.codeVerifier };
}

export function createPkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(48).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
  return { codeVerifier, codeChallenge };
}

export function saveSession(record: Omit<SessionRecord, 'expiresAt'>): SessionRecord {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  const full: SessionRecord = { ...record, expiresAt: now + SESSION_TTL_MS };
  sessions.set(record.id, full);
  return full;
}

export function getSession(sessionId: string | undefined): SessionRecord | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function deleteSession(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

function sanitizeStoredAccount(acc: StoredMetaAccount) {
  return {
    id: acc.id,
    platform: acc.platform,
    externalId: acc.externalId,
    name: acc.name,
    username: acc.username,
    avatarUrl: acc.avatarUrl,
    canPublish: acc.canPublish,
    status: acc.status,
    tokenExpiresAt: acc.tokenExpiresAt,
  };
}

export function getSanitizedAccounts(session: SessionRecord | null) {
  if (!session) return [];
  return session.accounts.map(sanitizeStoredAccount);
}

export function getSanitizedAvailableAccounts(session: SessionRecord | null) {
  if (!session) return [];
  const connectedIds = new Set(session.accounts.map((a) => a.id));
  const pool = new Map<string, StoredMetaAccount>();
  for (const acc of session.availableAccounts || []) pool.set(acc.id, acc);
  for (const acc of session.accounts) pool.set(acc.id, acc);
  return Array.from(pool.values()).map((acc) => ({
    ...sanitizeStoredAccount(acc),
    isConnected: connectedIds.has(acc.id),
  }));
}

export function renderOAuthCallbackHtml(
  success: boolean,
  errorMessage?: string,
  provider?: SocialProvider,
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS', provider: provider || 'facebook' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Authorization failed', provider };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const label =
    provider === 'tiktok' ? 'TikTok' : provider === 'instagram' ? 'Instagram' : 'Meta';
  const statusText = success
    ? `Your ${label} account was verified and automatically connected! Returning to SocialPost Pro...`
    : 'Connection could not be completed. You can close this window and try again.';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>SocialPost Pro — Account Connection</title></head>
  <body style="font-family: system-ui, sans-serif; padding: 32px; color: #17152B; text-align: center;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
