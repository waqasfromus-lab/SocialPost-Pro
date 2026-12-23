import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  createPkcePair,
  deleteSession,
  encryptSecret,
  getAppUrl,
  getMetaGraphVersion,
  getRedirectUri,
  getSanitizedAccounts,
  getSanitizedAvailableAccounts,
  getSession,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveSession,
  type StoredMetaAccount,
} from './server/oauthHelpers.ts';
import {
  executePublishJob,
  idempotencyMap,
  jobsMap,
  resolveSignedMediaToken,
  startJobScheduler,
  type PublishJob,
  type PublishTargetResult,
} from './server/jobQueue.ts';

dotenv.config();

const ADMIN_EMAIL = 'lessforall.online@gmail.com';
const UPLOADS_DIR = path.resolve('uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// Read projectId from firebase-applet-config.json for cryptographic JWT verification
let FIREBASE_PROJECT_ID = '';
try {
  const fbRaw = fs.readFileSync(path.resolve('firebase-applet-config.json'), 'utf8');
  const parsed = JSON.parse(fbRaw) as { projectId?: string };
  FIREBASE_PROJECT_ID = parsed.projectId || '';
} catch {
  FIREBASE_PROJECT_ID = '';
}

// Lightweight Google public cert cache for verifying Firebase ID tokens (no IAM required)
let cachedCerts: Record<string, string> = {};
let certsExpiry = 0;

async function getGoogleCerts(): Promise<Record<string, string>> {
  if (Date.now() < certsExpiry && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
  );
  if (!resp.ok) throw new Error('Unable to fetch Firebase public certificates.');
  const maxAgeMatch = resp.headers.get('cache-control')?.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpiry = Date.now() + maxAgeSec * 1000;
  return cachedCerts;
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

async function verifyFirebaseBearerToken(req: Request): Promise<VerifiedFirebaseUser | null> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  const parts = token.split('.');
  if (parts.length !== 3 || !FIREBASE_PROJECT_ID) return null;

  try {
    const [hdrB64, payloadB64, sigB64] = parts;
    const headerObj = JSON.parse(Buffer.from(hdrB64, 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    if (headerObj.alg !== 'RS256' || !headerObj.kid) return null;

    const certs = await getGoogleCerts();
    const cert = certs[headerObj.kid];
    if (!cert) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${hdrB64}.${payloadB64}`);
    verifier.end();
    const validSig = verifier.verify(cert, Buffer.from(sigB64, 'base64url'));
    if (!validSig) return null;

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      email?: string;
      email_verified?: boolean;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (!payload.sub || !payload.exp || payload.exp <= nowSec) return null;

    return {
      uid: payload.sub,
      email: payload.email || '',
      emailVerified: Boolean(payload.email_verified),
    };
  } catch {
    return null;
  }
}

// Server-side video registry anchored on globalThis
interface ServerVideoRecord {
  id: string;
  ownerUid: string;
  originalName: string;
  storedFilename: string;
  mimeType: string;
  sizeBytes: number;
  source: 'upload' | 'videocraft';
  createdAt: string;
}

const globalData = globalThis as typeof globalThis & {
  __spVideos?: Map<string, ServerVideoRecord>;
};
const videosMap = (globalData.__spVideos ??= new Map());

function safeResolveUploadPath(filename: string): string | null {
  if (!filename || path.basename(filename) !== filename) return null;
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return null;
  return resolved;
}

const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-m4v',
  'video/3gpp',
  'video/mpeg',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      const safeExt = /^\.(mp4|mov|webm|m4v|3gp|mpeg|mpg|jpg|jpeg|png|webp)$/.test(ext)
        ? ext
        : file.mimetype.startsWith('image/')
          ? '.png'
          : '.mp4';
      cb(null, `${crypto.randomUUID()}${safeExt}`);
    },
  }),
  limits: { fileSize: 500 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_VIDEO_MIMES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported format. Please upload MP4, MOV, WebM, M4V, 3GP, JPG, PNG, or WebP.'));
    }
  },
});

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

const TIKTOK_STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/tiktok/callback',
};

// Shared Gemini client (server-side only)
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// 1. Meta & System Configuration Status (never exposes secret values)
app.get('/api/meta/config', (_req: Request, res: Response) => {
  const appId = process.env['META_APP_ID']?.trim();
  const appSecret = process.env['META_APP_SECRET']?.trim();
  const missingVars: string[] = [];
  if (!appId) missingVars.push('META_APP_ID');
  if (!appSecret) missingVars.push('META_APP_SECRET');

  const geminiConfigured = Boolean(
    process.env['GEMINI_API_KEY'] && process.env['GEMINI_API_KEY'] !== 'MY_GEMINI_API_KEY',
  );

  const tiktokKey = process.env['TIKTOK_CLIENT_KEY']?.trim();
  const tiktokSecret = process.env['TIKTOK_CLIENT_SECRET']?.trim();
  const tiktokMissingVars: string[] = [];
  if (!tiktokKey) tiktokMissingVars.push('TIKTOK_CLIENT_KEY');
  if (!tiktokSecret) tiktokMissingVars.push('TIKTOK_CLIENT_SECRET');

  res.json({
    configured: missingVars.length === 0,
    missingVars,
    graphVersion: getMetaGraphVersion(),
    callbackUrl: getRedirectUri('/auth/callback'),
    tiktokConfigured: tiktokMissingVars.length === 0,
    tiktokMissingVars,
    tiktokCallbackUrl: getRedirectUri('/auth/tiktok/callback'),
    geminiConfigured,
    videocraftSecretConfigured: Boolean(process.env['VIDEOCRAFT_API_SECRET']?.trim()),
  });
});

// 1b. Official TikTok Login Kit & Content Posting API OAuth v2 (with PKCE S256)
app.get('/api/tiktok/auth/url', (req: Request, res: Response) => {
  const clientKey = process.env['TIKTOK_CLIENT_KEY']?.trim();
  const clientSecret = process.env['TIKTOK_CLIENT_SECRET']?.trim();
  if (!clientKey || !clientSecret) {
    res.status(412).json({
      error: 'TIKTOK_NOT_CONFIGURED',
      message: 'TikTok Developer App credentials (TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET) are missing in Settings > Secrets.',
    });
    return;
  }

  const { codeVerifier, codeChallenge } = createPkcePair();
  const { state, nonce } = createOAuthState('tiktok', codeVerifier);
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...TIKTOK_STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });

  const switchAccount = req.query['switch'] === '1';
  const params = new URLSearchParams({
    client_key: clientKey,
    scope: 'user.info.basic,video.publish,video.upload',
    response_type: 'code',
    redirect_uri: getRedirectUri('/auth/tiktok/callback'),
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });
  if (switchAccount) {
    params.set('disable_auto_auth', '1');
  }

  res.json({
    url: `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`,
    provider: 'tiktok',
  });
});

app.get(['/auth/tiktok/callback', '/auth/tiktok/callback/'], async (req: Request, res: Response) => {
  const error = typeof req.query['error_description'] === 'string'
    ? req.query['error_description']
    : typeof req.query['error'] === 'string'
      ? req.query['error']
      : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, TIKTOK_STATE_COOKIE_BASE);

  const stateCheck = consumeOAuthState(state, stateNonce);
  if (error || !code || !stateCheck.valid || !stateCheck.codeVerifier) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, error || 'Invalid or expired TikTok OAuth state.'));
    return;
  }

  const clientKey = process.env['TIKTOK_CLIENT_KEY']?.trim() || '';
  const clientSecret = process.env['TIKTOK_CLIENT_SECRET']?.trim() || '';

  try {
    const tokenResp = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_key: clientKey,
        client_secret: clientSecret,
        code,
        grant_type: 'authorization_code',
        redirect_uri: getRedirectUri('/auth/tiktok/callback'),
        code_verifier: stateCheck.codeVerifier,
      }),
    });

    const tokenData = (await tokenResp.json().catch(() => ({}))) as {
      access_token?: string;
      open_id?: string;
      expires_in?: number;
      scope?: string;
      error_description?: string;
      error?: string;
    };

    if (!tokenResp.ok || !tokenData.access_token || !tokenData.open_id) {
      throw new Error(tokenData.error_description || tokenData.error || 'TikTok token exchange failed.');
    }

    const tokenExpiresAt = new Date(
      Date.now() + (tokenData.expires_in || 86400) * 1000,
    ).toISOString();
    const grantedScopes = (tokenData.scope || '').split(',').map((s) => s.trim());
    const canPublish =
      grantedScopes.includes('video.publish') || grantedScopes.includes('video.upload');

    // Fetch TikTok creator profile info
    let displayName = 'TikTok Account';
    let username = tokenData.open_id;
    let avatarUrl = '';
    try {
      const infoResp = await fetch(
        'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url,username',
        { headers: { Authorization: `Bearer ${tokenData.access_token}` } },
      );
      const infoData = (await infoResp.json().catch(() => ({}))) as {
        data?: { user?: { display_name?: string; avatar_url?: string; username?: string } };
      };
      if (infoData.data?.user) {
        displayName = infoData.data.user.display_name || displayName;
        username = infoData.data.user.username || username;
        avatarUrl = infoData.data.user.avatar_url || '';
      }
    } catch {
      // Non-fatal profile fetch
    }

    const existingSid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const existingSession = getSession(existingSid);
    const connectedMap = new Map<string, StoredMetaAccount>();
    for (const acc of existingSession?.accounts || []) {
      connectedMap.set(acc.id, acc);
    }
    const availableMap = new Map<string, StoredMetaAccount>();
    for (const acc of existingSession?.availableAccounts || existingSession?.accounts || []) {
      availableMap.set(acc.id, acc);
    }

    const encToken = encryptSecret(tokenData.access_token);
    const ttAccountId = `tt_${tokenData.open_id}`;
    const storedTikTok: StoredMetaAccount = {
      id: ttAccountId,
      platform: 'tiktok',
      externalId: tokenData.open_id,
      name: displayName,
      username,
      avatarUrl,
      canPublish,
      status: 'connected',
      tokenExpiresAt,
      pageId: '',
      encryptedAccessToken: encToken.ciphertext,
      iv: encToken.iv,
      authTag: encToken.authTag,
    };
    availableMap.set(ttAccountId, storedTikTok);
    // Automatically connect authorized TikTok account right after login
    connectedMap.set(ttAccountId, storedTikTok);

    const sessionId = existingSession?.id || crypto.randomBytes(32).toString('hex');
    const encDummyUser = existingSession
      ? {
          ciphertext: existingSession.encryptedUserToken,
          iv: existingSession.userTokenIv,
          authTag: existingSession.userTokenTag,
        }
      : encryptSecret(tokenData.access_token);

    saveSession({
      id: sessionId,
      encryptedUserToken: encDummyUser.ciphertext,
      userTokenIv: encDummyUser.iv,
      userTokenTag: encDummyUser.authTag,
      metaUserName: existingSession?.metaUserName || displayName,
      accounts: Array.from(connectedMap.values()),
      availableAccounts: Array.from(availableMap.values()),
    });

    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.type('html').send(renderOAuthCallbackHtml(true, undefined, 'tiktok'));
  } catch (err) {
    console.error('TikTok OAuth callback error:', err);
    res
      .status(500)
      .type('html')
      .send(
        renderOAuthCallbackHtml(
          false,
          err instanceof Error ? err.message : 'TikTok authorization failed.',
          'tiktok',
        ),
      );
  }
});

// 2. Official Meta OAuth URL generator
app.get('/api/meta/auth/url', (req: Request, res: Response) => {
  const appId = process.env['META_APP_ID']?.trim();
  const appSecret = process.env['META_APP_SECRET']?.trim();
  if (!appId || !appSecret) {
    res.status(412).json({
      error: 'META_NOT_CONFIGURED',
      message: 'Meta Developer App credentials (META_APP_ID and META_APP_SECRET) are missing in Settings > Secrets.',
    });
    return;
  }

  const provider = req.query['provider'] === 'instagram' ? 'instagram' : 'facebook';
  const { state, nonce } = createOAuthState(provider);
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });

  const scopes =
    provider === 'instagram'
      ? 'public_profile,pages_show_list,pages_read_engagement,pages_manage_posts,instagram_basic,instagram_content_publish'
      : 'public_profile,pages_show_list,pages_read_engagement,pages_manage_posts';

  const switchAccount = req.query['switch'] === '1';
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: getRedirectUri('/auth/callback'),
    response_type: 'code',
    scope: scopes,
    state,
    auth_type: switchAccount ? 'reauthenticate' : 'rerequest',
  });

  const version = getMetaGraphVersion();
  res.json({
    url: `https://www.facebook.com/${version}/dialog/oauth?${params.toString()}`,
    provider,
  });
});

// 3. Official Meta OAuth Callback Handler (registers both with & without trailing slash)
app.get(['/auth/callback', '/auth/callback/'], async (req: Request, res: Response) => {
  const error = typeof req.query['error_description'] === 'string'
    ? req.query['error_description']
    : typeof req.query['error'] === 'string'
      ? req.query['error']
      : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  const stateCheck = consumeOAuthState(state, stateNonce);
  if (error || !code || !stateCheck.valid) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, error || 'Invalid or expired OAuth state.'));
    return;
  }

  const appId = process.env['META_APP_ID']?.trim() || '';
  const appSecret = process.env['META_APP_SECRET']?.trim() || '';
  const version = getMetaGraphVersion();

  try {
    // Exchange code for short-lived token
    const tokenParams = new URLSearchParams({
      client_id: appId,
      client_secret: appSecret,
      redirect_uri: getRedirectUri('/auth/callback'),
      code,
    });
    const shortResp = await fetch(
      `https://graph.facebook.com/${version}/oauth/access_token?${tokenParams.toString()}`,
    );
    const shortData = (await shortResp.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error?: { message?: string };
    };
    if (!shortResp.ok || !shortData.access_token) {
      throw new Error(shortData.error?.message || 'Failed to exchange authorization code.');
    }

    // Exchange short-lived token for long-lived user token
    let userToken = shortData.access_token;
    let expiresInSec = shortData.expires_in || 3600;
    try {
      const longParams = new URLSearchParams({
        grant_type: 'fb_exchange_token',
        client_id: appId,
        client_secret: appSecret,
        fb_exchange_token: shortData.access_token,
      });
      const longResp = await fetch(
        `https://graph.facebook.com/${version}/oauth/access_token?${longParams.toString()}`,
      );
      const longData = (await longResp.json().catch(() => ({}))) as {
        access_token?: string;
        expires_in?: number;
      };
      if (longResp.ok && longData.access_token) {
        userToken = longData.access_token;
        expiresInSec = longData.expires_in || 5184000;
      }
    } catch {
      // Keep short-lived token if upgrade fails
    }

    const tokenExpiresAt = new Date(Date.now() + expiresInSec * 1000).toISOString();

    // Fetch Meta user profile
    const meResp = await fetch(
      `https://graph.facebook.com/${version}/me?fields=id,name&access_token=${encodeURIComponent(userToken)}`,
    );
    const meData = (await meResp.json().catch(() => ({}))) as { id?: string; name?: string };

    // Fetch managed Facebook Pages & linked Instagram Professional Accounts
    const pagesResp = await fetch(
      `https://graph.facebook.com/${version}/me/accounts?fields=id,name,picture{url},access_token,tasks,instagram_business_account{id,username,name,profile_picture_url}&access_token=${encodeURIComponent(userToken)}`,
    );
    const pagesData = (await pagesResp.json().catch(() => ({}))) as {
      data?: Array<{
        id: string;
        name: string;
        access_token: string;
        tasks?: string[];
        picture?: { data?: { url?: string } };
        instagram_business_account?: {
          id: string;
          username?: string;
          name?: string;
          profile_picture_url?: string;
        };
      }>;
      error?: { message?: string };
    };

    if (!pagesResp.ok) {
      throw new Error(pagesData.error?.message || 'Unable to load authorized Facebook Pages.');
    }

    const existingSid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const existingSession = getSession(existingSid);
    const connectedMap = new Map<string, StoredMetaAccount>();
    for (const acc of existingSession?.accounts || []) {
      connectedMap.set(acc.id, acc);
    }
    const availableMap = new Map<string, StoredMetaAccount>();
    for (const acc of existingSession?.availableAccounts || existingSession?.accounts || []) {
      availableMap.set(acc.id, acc);
    }

    for (const page of pagesData.data || []) {
      const tasks = Array.isArray(page.tasks) ? page.tasks : [];
      const canPublish = tasks.includes('CREATE_CONTENT') || tasks.includes('MANAGE') || tasks.includes('MODERATE');
      const encPageToken = encryptSecret(page.access_token);
      const fbAccountId = `fb_${page.id}`;

      const storedFb: StoredMetaAccount = {
        id: fbAccountId,
        platform: 'facebook',
        externalId: page.id,
        name: page.name,
        username: page.id,
        avatarUrl: page.picture?.data?.url || '',
        canPublish,
        status: 'connected',
        tokenExpiresAt,
        pageId: page.id,
        encryptedAccessToken: encPageToken.ciphertext,
        iv: encPageToken.iv,
        authTag: encPageToken.authTag,
      };
      availableMap.set(fbAccountId, storedFb);
      // Automatically connect authorized Facebook Page right after login
      connectedMap.set(fbAccountId, storedFb);

      const ig = page.instagram_business_account;
      if (ig && ig.id) {
        const igAccountId = `ig_${ig.id}`;
        const storedIg: StoredMetaAccount = {
          id: igAccountId,
          platform: 'instagram',
          externalId: ig.id,
          name: ig.name || ig.username || 'Instagram Professional',
          username: ig.username || ig.id,
          avatarUrl: ig.profile_picture_url || '',
          canPublish,
          status: 'connected',
          tokenExpiresAt,
          pageId: page.id,
          encryptedAccessToken: encPageToken.ciphertext,
          iv: encPageToken.iv,
          authTag: encPageToken.authTag,
        };
        availableMap.set(igAccountId, storedIg);
        // Automatically connect linked Instagram Professional account right after login
        connectedMap.set(igAccountId, storedIg);
      }
    }

    const encUser = encryptSecret(userToken);
    const sessionId = existingSession?.id || crypto.randomBytes(32).toString('hex');
    saveSession({
      id: sessionId,
      encryptedUserToken: encUser.ciphertext,
      userTokenIv: encUser.iv,
      userTokenTag: encUser.authTag,
      metaUserName: meData.name || 'Meta User',
      accounts: Array.from(connectedMap.values()),
      availableAccounts: Array.from(availableMap.values()),
    });

    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.type('html').send(renderOAuthCallbackHtml(true, undefined, stateCheck.provider));
  } catch (err) {
    console.error('Meta OAuth callback error:', err);
    res
      .status(500)
      .type('html')
      .send(
        renderOAuthCallbackHtml(
          false,
          err instanceof Error ? err.message : 'Meta token exchange failed.',
          stateCheck.provider,
        ),
      );
  }
});

// 4. Connected & Discovered Device Accounts Status (sanitized — zero tokens exposed)
app.get('/api/meta/accounts', (req: Request, res: Response) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getSession(sid);
  res.json({
    connected: Boolean(session && session.accounts.length > 0),
    metaUserName: session?.metaUserName || null,
    accounts: getSanitizedAccounts(session),
    availableAccounts: getSanitizedAvailableAccounts(session),
  });
});

// 4b. Select / Connect or Disconnect Discovered Accounts (Origin-validated CSRF guard)
app.post('/api/meta/accounts/select', (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getSession(sid);
  if (!session) {
    res.status(401).json({ error: 'No active login session found. Please sign in to your account first.' });
    return;
  }

  const availablePool = new Map<string, StoredMetaAccount>();
  for (const acc of session.availableAccounts || []) availablePool.set(acc.id, acc);
  for (const acc of session.accounts) availablePool.set(acc.id, acc);

  const accountId = typeof req.body?.accountId === 'string' ? req.body.accountId : '';
  const action = req.body?.action === 'disconnect' ? 'disconnect' : req.body?.action === 'connect' ? 'connect' : null;
  const accountIdsRaw = Array.isArray(req.body?.accountIds) ? req.body.accountIds : null;

  if (accountId && action) {
    const connectedMap = new Map<string, StoredMetaAccount>();
    for (const acc of session.accounts) connectedMap.set(acc.id, acc);
    if (action === 'connect') {
      const target = availablePool.get(accountId);
      if (target) connectedMap.set(target.id, target);
    } else {
      connectedMap.delete(accountId);
    }
    session.accounts = Array.from(connectedMap.values());
    session.availableAccounts = Array.from(availablePool.values());
  } else if (accountIdsRaw) {
    const chosenIds = accountIdsRaw.filter((id: unknown): id is string => typeof id === 'string');
    const nextConnected: StoredMetaAccount[] = [];
    const seen = new Set<string>();
    for (const id of chosenIds) {
      const found = availablePool.get(id);
      if (found && !seen.has(found.id)) {
        seen.add(found.id);
        nextConnected.push(found);
      }
    }
    session.accounts = nextConnected;
    session.availableAccounts = Array.from(availablePool.values());
  }

  res.json({
    ok: true,
    accounts: getSanitizedAccounts(session),
    availableAccounts: getSanitizedAvailableAccounts(session),
  });
});

// 5. Disconnect Account or Clear Session (Origin-validated CSRF guard)
app.post('/api/meta/accounts/disconnect', (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getSession(sid);
  const accountId = typeof req.body?.accountId === 'string' ? req.body.accountId : '';
  if (session && accountId) {
    const availablePool = new Map<string, StoredMetaAccount>();
    for (const acc of session.availableAccounts || []) availablePool.set(acc.id, acc);
    for (const acc of session.accounts) availablePool.set(acc.id, acc);
    session.availableAccounts = Array.from(availablePool.values());
    session.accounts = session.accounts.filter((a) => a.id !== accountId);
    res.json({
      ok: true,
      accounts: getSanitizedAccounts(session),
      availableAccounts: getSanitizedAvailableAccounts(session),
    });
    return;
  }
  deleteSession(sid);
  res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  res.json({ ok: true, accounts: [], availableAccounts: [] });
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  deleteSession(sid);
  res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  res.json({ ok: true });
});

// 6. Server-side Gemini AI Caption Generator (English, Urdu, Roman Urdu)
app.post('/api/ai/generate-caption', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(412).json({
      error: 'GEMINI_NOT_CONFIGURED',
      message: 'Gemini API key is not configured. Please check Settings > Secrets.',
    });
    return;
  }

  const productName = String(req.body?.productName || '').slice(0, 120).trim();
  const productDescription = String(req.body?.productDescription || '').slice(0, 1500).trim();
  const price = String(req.body?.price || '').slice(0, 64).trim();
  const whatsappNumber = String(req.body?.whatsappNumber || '').slice(0, 32).trim();
  const websiteUrl = String(req.body?.websiteUrl || '').slice(0, 300).trim();
  const hashtags = String(req.body?.hashtags || '').slice(0, 400).trim();
  const language = ['en', 'ur', 'roman-ur'].includes(req.body?.language)
    ? (req.body.language as 'en' | 'ur' | 'roman-ur')
    : 'en';

  if (!productName && !productDescription) {
    res.status(400).json({ error: 'Please enter a product name or description first.' });
    return;
  }

  const langInstruction =
    language === 'ur'
      ? 'Write ALL captions strictly in natural, persuasive Urdu script (اردو). Keep hashtags concise.'
      : language === 'roman-ur'
        ? 'Write ALL captions in friendly, natural Roman Urdu (Urdu words written in English letters, popular in Pakistan/India e-commerce).'
        : 'Write ALL captions in crisp, engaging English suitable for social commerce.';

  const prompt = [
    'Generate high-converting promotional product video captions for Facebook, Instagram, and TikTok.',
    langInstruction,
    `Product Name: ${productName || 'Not specified'}`,
    productDescription ? `Description: ${productDescription}` : '',
    price ? `Price: ${price}` : '',
    whatsappNumber ? `WhatsApp Order Contact: ${whatsappNumber}` : '',
    websiteUrl ? `Website Link: ${websiteUrl}` : '',
    hashtags ? `Preferred Hashtags: ${hashtags}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      system_instruction:
        'You are a senior social commerce copywriter. Produce punchy, authentic product video captions without spammy clutter or fake claims. Facebook captions can be slightly more informative with link/WhatsApp call-to-action. Instagram captions should be crisp with a strong hook and clean hashtags. TikTok captions should be short, high-energy, and trend-friendly with relevant hashtags.',
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            captionCommon: { type: 'string', description: 'Balanced caption suitable for Facebook, Instagram, and TikTok.' },
            captionFacebook: { type: 'string', description: 'Facebook Page optimized product video caption.' },
            captionInstagram: { type: 'string', description: 'Instagram Reels optimized product video caption.' },
            captionTikTok: { type: 'string', description: 'TikTok short-form video caption with punchy hook and hashtags.' },
            suggestedHashtags: { type: 'string', description: 'Space-separated relevant hashtags.' },
          },
          required: ['captionCommon', 'captionFacebook', 'captionInstagram', 'captionTikTok', 'suggestedHashtags'],
        },
      },
    });

    const raw = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(raw) as {
      captionCommon?: string;
      captionFacebook?: string;
      captionInstagram?: string;
      captionTikTok?: string;
      suggestedHashtags?: string;
    };

    res.json({
      captionCommon: (parsed.captionCommon || '').slice(0, 2200),
      captionFacebook: (parsed.captionFacebook || '').slice(0, 2200),
      captionInstagram: (parsed.captionInstagram || '').slice(0, 2200),
      captionTikTok: (parsed.captionTikTok || '').slice(0, 2200),
      suggestedHashtags: (parsed.suggestedHashtags || '').slice(0, 600),
    });
  } catch (err) {
    console.error('Gemini caption error:', err);
    res.status(500).json({
      error: 'CAPTION_GENERATION_FAILED',
      message: err instanceof Error ? err.message : 'Unable to generate caption right now.',
    });
  }
});

// 7. Video Upload, Range Streaming & Management
app.post('/api/videos/upload', upload.single('video'), async (req: Request, res: Response) => {
  const user = await verifyFirebaseBearerToken(req);
  const file = req.file;
  if (!file) {
    res.status(400).json({ error: 'No video file uploaded.' });
    return;
  }

  const videoId = crypto.randomUUID();
  const record: ServerVideoRecord = {
    id: videoId,
    ownerUid: user?.uid || 'local-guest',
    originalName: String(file.originalname || 'product-video.mp4').slice(0, 180),
    storedFilename: file.filename,
    mimeType: file.mimetype || 'video/mp4',
    sizeBytes: file.size,
    source: 'upload',
    createdAt: new Date().toISOString(),
  };
  videosMap.set(videoId, record);

  res.status(201).json({
    serverVideoId: record.id,
    filename: record.originalName,
    mimeType: record.mimeType,
    sizeBytes: record.sizeBytes,
    streamUrl: `/api/videos/${record.id}/stream`,
    createdAt: record.createdAt,
  });
});

app.get('/api/videos/:videoId/stream', (req: Request, res: Response) => {
  const record = videosMap.get(req.params['videoId'] || '');
  if (!record) {
    res.status(404).json({ error: 'Video not found.' });
    return;
  }
  const resolved = safeResolveUploadPath(record.storedFilename);
  if (!resolved || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Video file missing on disk.' });
    return;
  }

  const stat = fs.statSync(resolved);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range) {
    const match = range.match(/bytes=(\d+)-(\d*)/);
    if (!match) {
      res.status(416).end();
      return;
    }
    const start = Number(match[1]);
    const end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;
    if (start >= fileSize || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Length', String(end - start + 1));
    res.setHeader('Content-Type', record.mimeType);
    fs.createReadStream(resolved, { start, end }).pipe(res);
  } else {
    res.status(200);
    res.setHeader('Content-Length', String(fileSize));
    res.setHeader('Content-Type', record.mimeType);
    res.setHeader('Accept-Ranges', 'bytes');
    fs.createReadStream(resolved).pipe(res);
  }
});

// Signed temporary public media route for Instagram Graph API container ingestion
app.get('/api/media/public/:token', (req: Request, res: Response) => {
  const videoPath = resolveSignedMediaToken(req.params['token'] || '');
  if (!videoPath || !videoPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(videoPath)) {
    res.status(404).json({ error: 'Media link expired or not found.' });
    return;
  }
  const stat = fs.statSync(videoPath);
  res.setHeader('Content-Type', 'video/mp4');
  res.setHeader('Content-Length', String(stat.size));
  res.setHeader('Accept-Ranges', 'bytes');
  fs.createReadStream(videoPath).pipe(res);
});

app.delete('/api/videos/:videoId', async (req: Request, res: Response) => {
  const user = await verifyFirebaseBearerToken(req);
  const videoId = req.params['videoId'] || '';
  const record = videosMap.get(videoId);
  if (!record) {
    res.status(404).json({ error: 'Video not found.' });
    return;
  }
  if (record.ownerUid !== 'local-guest' && record.ownerUid !== user?.uid) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const resolved = safeResolveUploadPath(record.storedFilename);
  if (resolved && fs.existsSync(resolved)) {
    try {
      await fs.promises.unlink(resolved);
    } catch {
      // ignore
    }
  }
  videosMap.delete(videoId);
  res.json({ ok: true });
});

// 8. VideoCraft AI Product Video Maker Integration Point
function isSafePublicHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

app.post('/api/integrations/videocraft/import', async (req: Request, res: Response) => {
  const configuredSecret = process.env['VIDEOCRAFT_API_SECRET']?.trim();
  if (configuredSecret) {
    const supplied = String(req.headers['x-videocraft-secret'] || '');
    const a = Buffer.from(configuredSecret, 'utf8');
    const b = Buffer.from(supplied, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: 'Invalid VideoCraft integration secret.' });
      return;
    }
  }

  const videoUrl = String(req.body?.videoUrl || '').trim();
  const title = String(req.body?.title || 'VideoCraft Export').slice(0, 120);
  if (!isSafePublicHttpsUrl(videoUrl)) {
    res.status(400).json({ error: 'Please provide a valid public HTTPS video URL.' });
    return;
  }

  try {
    const remoteResp = await fetch(videoUrl);
    if (!remoteResp.ok) {
      res.status(400).json({ error: `Unable to fetch remote video (HTTP ${remoteResp.status}).` });
      return;
    }
    const contentType = (remoteResp.headers.get('content-type') || 'video/mp4').split(';')[0];
    if (!ALLOWED_VIDEO_MIMES.has(contentType)) {
      res.status(400).json({ error: 'Remote URL did not return a supported video MIME type.' });
      return;
    }
    const buf = Buffer.from(await remoteResp.arrayBuffer());
    if (buf.length > 150 * 1024 * 1024) {
      res.status(413).json({ error: 'Imported video exceeds 150MB limit.' });
      return;
    }
    const filename = `${crypto.randomUUID()}.mp4`;
    const resolved = safeResolveUploadPath(filename);
    if (!resolved) {
      res.status(500).json({ error: 'Storage path error.' });
      return;
    }
    await fs.promises.writeFile(resolved, buf);
    const user = await verifyFirebaseBearerToken(req);
    const id = crypto.randomUUID();
    const record: ServerVideoRecord = {
      id,
      ownerUid: user?.uid || 'local-guest',
      originalName: `${title}.mp4`,
      storedFilename: filename,
      mimeType: contentType,
      sizeBytes: buf.length,
      source: 'videocraft',
      createdAt: new Date().toISOString(),
    };
    videosMap.set(id, record);
    res.status(201).json({
      serverVideoId: id,
      title,
      filename: record.originalName,
      sizeBytes: buf.length,
      streamUrl: `/api/videos/${id}/stream`,
      source: 'videocraft',
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to import video from VideoCraft.',
    });
  }
});

// 9. One-Tap Publishing & Scheduling Queue
app.post('/api/publish', async (req: Request, res: Response) => {
  const user = await verifyFirebaseBearerToken(req);
  const clientRequestId = String(req.body?.clientRequestId || '').trim();
  if (!clientRequestId || clientRequestId.length > 128) {
    res.status(400).json({ error: 'Missing clientRequestId for duplicate-publish protection.' });
    return;
  }

  // Idempotency guard: prevent duplicate publish if tapped twice
  const existingJobId = idempotencyMap.get(clientRequestId);
  if (existingJobId && jobsMap.has(existingJobId)) {
    res.status(200).json({ duplicatePrevented: true, job: jobsMap.get(existingJobId) });
    return;
  }

  const videoServerId = String(req.body?.videoServerId || '').trim();
  const videoRec = videosMap.get(videoServerId);
  const videoPath = videoRec ? safeResolveUploadPath(videoRec.storedFilename) || '' : '';

  const accountIds: string[] = Array.isArray(req.body?.accountIds)
    ? req.body.accountIds.filter((id: unknown): id is string => typeof id === 'string').slice(0, 20)
    : [];
  const targetPlatforms: Array<'facebook' | 'instagram' | 'tiktok'> = Array.isArray(req.body?.targetPlatforms)
    ? req.body.targetPlatforms.filter(
        (p: unknown): p is 'facebook' | 'instagram' | 'tiktok' =>
          p === 'facebook' || p === 'instagram' || p === 'tiktok',
      )
    : [];

  if (accountIds.length === 0 && targetPlatforms.length === 0) {
    res.status(400).json({ error: 'Please select at least one publishing account.' });
    return;
  }

  const sid = (req.cookies?.[SESSION_COOKIE_NAME] as string | undefined) || '';
  const session = getSession(sid);
  const nowIso = new Date().toISOString();

  const targets =
    accountIds.length > 0
      ? accountIds.map((id) => {
          const acc = session?.accounts.find((a) => a.id === id);
          const inferredPlatform: 'facebook' | 'instagram' | 'tiktok' = id.startsWith('ig_')
            ? 'instagram'
            : id.startsWith('tt_')
              ? 'tiktok'
              : 'facebook';
          const fallbackName =
            inferredPlatform === 'instagram'
              ? 'Instagram Account'
              : inferredPlatform === 'tiktok'
                ? 'TikTok Account'
                : 'Facebook Page';
          return {
            accountId: id,
            platform: acc?.platform || inferredPlatform,
            accountName: acc?.name || fallbackName,
            externalId: acc?.externalId || id,
            status: 'waiting' as const,
            progress: 5,
            updatedAt: nowIso,
          };
        })
      : targetPlatforms.map((platform) => ({
          accountId: platform,
          platform,
          accountName:
            platform === 'instagram'
              ? 'Instagram Account'
              : platform === 'tiktok'
                ? 'TikTok Account'
                : 'Facebook Page',
          externalId: platform,
          status: 'waiting' as const,
          progress: 5,
          updatedAt: nowIso,
        }));

  const scheduledAt = typeof req.body?.scheduledAt === 'string' && req.body.scheduledAt.trim()
    ? req.body.scheduledAt.trim()
    : undefined;
  const isScheduled = Boolean(scheduledAt && new Date(scheduledAt).getTime() > Date.now() + 5000);

  const jobId = `job_${crypto.randomUUID()}`;
  const job: PublishJob = {
    id: jobId,
    clientRequestId,
    sessionId: sid,
    ownerUid: user?.uid || 'local-guest',
    postId: String(req.body?.postId || ''),
    videoServerId,
    videoPath,
    videoTitle: String(req.body?.videoTitle || videoRec?.originalName || 'Product Video').slice(0, 120),
    productName: String(req.body?.productName || '').slice(0, 120),
    captionFacebook: String(req.body?.captionFacebook || '').slice(0, 2200),
    captionInstagram: String(req.body?.captionInstagram || '').slice(0, 2200),
    captionTikTok: String(req.body?.captionTikTok || req.body?.captionInstagram || req.body?.captionFacebook || '').slice(0, 2200),
    status: isScheduled ? 'scheduled' : 'running',
    scheduledAt,
    timezone: String(req.body?.timezone || 'UTC').slice(0, 64),
    targets,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  jobsMap.set(jobId, job);
  idempotencyMap.set(clientRequestId, jobId);

  if (!isScheduled) {
    // Allow immediate execution asynchronously so client can poll live progress ring
    job.status = 'scheduled'; // Reset briefly so executePublishJob enters cleanly
    setTimeout(() => {
      void executePublishJob(job);
    }, 150);
  }

  res.status(202).json({ duplicatePrevented: false, job: sanitizeJob(job) });
});

app.post('/api/publish/retry', async (req: Request, res: Response) => {
  const jobId = String(req.body?.jobId || '').trim();
  const job = jobsMap.get(jobId);
  if (!job) {
    res.status(404).json({ error: 'Publishing job not found on server.' });
    return;
  }
  const failedIds = job.targets.filter((t: PublishTargetResult) => t.status === 'failed').map((t: PublishTargetResult) => t.accountId);
  if (failedIds.length === 0) {
    res.json({ job: sanitizeJob(job) });
    return;
  }
  // Refresh sessionId in case the user reconnected Meta OAuth
  const sid = (req.cookies?.[SESSION_COOKIE_NAME] as string | undefined) || job.sessionId;
  job.sessionId = sid;
  for (const t of job.targets) {
    if (failedIds.includes(t.accountId)) {
      t.status = 'waiting';
      t.progress = 5;
      t.error = undefined;
      t.updatedAt = new Date().toISOString();
    }
  }
  job.status = 'scheduled';
  setTimeout(() => {
    void executePublishJob(job, failedIds);
  }, 100);
  res.json({ job: sanitizeJob(job) });
});

app.get('/api/jobs/:jobId', (req: Request, res: Response) => {
  const job = jobsMap.get(req.params['jobId'] || '');
  if (!job) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }
  res.json({ job: sanitizeJob(job) });
});

app.get('/api/jobs', async (req: Request, res: Response) => {
  const user = await verifyFirebaseBearerToken(req);
  const all = Array.from(jobsMap.values()).filter((j) =>
    user ? j.ownerUid === user.uid || j.ownerUid === 'local-guest' : j.ownerUid === 'local-guest',
  );
  res.json({ jobs: all.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(sanitizeJob) });
});

function sanitizeJob(job: PublishJob) {
  return {
    id: job.id,
    clientRequestId: job.clientRequestId,
    postId: job.postId,
    videoServerId: job.videoServerId,
    videoTitle: job.videoTitle,
    productName: job.productName,
    status: job.status,
    scheduledAt: job.scheduledAt,
    timezone: job.timezone,
    targets: job.targets,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

// 10. Storage Usage for Settings
app.get('/api/storage/summary', async (req: Request, res: Response) => {
  const user = await verifyFirebaseBearerToken(req);
  const uid = user?.uid || 'local-guest';
  let totalBytes = 0;
  let videoCount = 0;
  for (const v of videosMap.values()) {
    if (v.ownerUid === uid) {
      totalBytes += v.sizeBytes;
      videoCount += 1;
    }
  }
  res.json({ totalBytes, videoCount, quotaBytes: 2 * 1024 * 1024 * 1024 });
});

// 11. Protected Admin Endpoints (cryptographically verifies Firebase ID token)
app.get('/api/admin/overview', async (req: Request, res: Response) => {
  const user = await verifyFirebaseBearerToken(req);
  if (!user || !user.emailVerified || user.email.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
    res.status(403).json({ error: 'Administrator verification required.' });
    return;
  }

  let totalStorageBytes = 0;
  for (const v of videosMap.values()) totalStorageBytes += v.sizeBytes;
  const jobs = Array.from(jobsMap.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  res.json({
    totalVideos: videosMap.size,
    totalStorageBytes,
    totalJobs: jobs.length,
    failedJobsCount: jobs.filter((j) => j.status === 'failed' || j.status === 'partial').length,
    scheduledJobsCount: jobs.filter((j) => j.status === 'scheduled').length,
    jobs: jobs.slice(0, 50).map(sanitizeJob),
    integrations: {
      metaAppConfigured: Boolean(process.env['META_APP_ID'] && process.env['META_APP_SECRET']),
      tiktokConfigured: Boolean(process.env['TIKTOK_CLIENT_KEY'] && process.env['TIKTOK_CLIENT_SECRET']),
      geminiConfigured: Boolean(process.env['GEMINI_API_KEY'] && process.env['GEMINI_API_KEY'] !== 'MY_GEMINI_API_KEY'),
      videocraftConfigured: Boolean(process.env['VIDEOCRAFT_API_SECRET']),
      graphVersion: getMetaGraphVersion(),
      callbackUrl: getRedirectUri('/auth/callback'),
      tiktokCallbackUrl: getRedirectUri('/auth/tiktok/callback'),
      appUrl: getAppUrl(),
    },
  });
});

app.post('/api/admin/jobs/:jobId/retry', async (req: Request, res: Response) => {
  const user = await verifyFirebaseBearerToken(req);
  if (!user || !user.emailVerified || user.email.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
    res.status(403).json({ error: 'Administrator verification required.' });
    return;
  }
  const job = jobsMap.get(req.params['jobId'] || '');
  if (!job) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }
  const failedIds = job.targets.filter((t: PublishTargetResult) => t.status === 'failed').map((t: PublishTargetResult) => t.accountId);
  if (failedIds.length > 0) {
    job.status = 'scheduled';
    setTimeout(() => {
      void executePublishJob(job, failedIds);
    }, 100);
  }
  res.json({ job: sanitizeJob(job) });
});

// Express error handler (surfaces Multer file errors cleanly)
app.use((err: Error, _req: Request, res: Response, _next: express.NextFunction) => {
  console.error('Server error:', err.message);
  res.status(400).json({ error: err.message || 'Request failed.' });
});

async function startServer() {
  startJobScheduler();
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }
  app.listen(port, '0.0.0.0', () => {
    console.log(`SocialPost Pro server listening on http://0.0.0.0:${port}`);
  });
}

void startServer();
