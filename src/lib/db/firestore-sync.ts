import crypto from 'node:crypto';
import { exportFullBackup, importFullBackup } from './repositories';

export interface CloudSyncStatus {
  configured: boolean;
  provider: 'firebase_firestore' | 'none';
  projectId: string | null;
  hydrated: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export interface ParsedFirebaseCreds {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

const LEARNER_DOC_ID = 'primary-learner';
const COLLECTION_ROOT = 'nihongo_lab_learners';
const MAX_CHUNK_BYTES = 450_000;

let hydratedOnce = false;
let hydratingPromise: Promise<void> | null = null;
let lastSyncedAt: string | null = null;
let lastError: string | null = null;
let cachedRemoteVersion: string | null = null;
let cachedAccessToken: { token: string; expiresAtMs: number; clientEmail: string } | null = null;

export function parseFirebaseCredentials(): ParsedFirebaseCreds | null {
  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      const projectId = String(parsed.project_id || parsed.projectId || '').trim();
      const clientEmail = String(parsed.client_email || parsed.clientEmail || '').trim();
      const privateKey = String(parsed.private_key || parsed.privateKey || '')
        .replace(/\\n/g, '\n')
        .trim();
      if (projectId && clientEmail && privateKey) {
        return { projectId, clientEmail, privateKey };
      }
    } catch {
      lastError = 'FIREBASE_SERVICE_ACCOUNT_JSON 格式無法解析，請確認為完整 JSON 字串。';
      return null;
    }
  }

  const projectId = (process.env.FIREBASE_PROJECT_ID || '').trim();
  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();

  if (projectId && clientEmail && privateKey) {
    return { projectId, clientEmail, privateKey };
  }
  return null;
}

export function isFirebaseConfigured(): boolean {
  return parseFirebaseCredentials() !== null;
}

export function getCloudSyncStatus(): CloudSyncStatus {
  const creds = parseFirebaseCredentials();
  return {
    configured: creds !== null,
    provider: creds ? 'firebase_firestore' : 'none',
    projectId: creds ? creds.projectId : null,
    hydrated: hydratedOnce,
    lastSyncedAt,
    lastError,
  };
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

/**
 * Exchanges Firebase Service Account credentials for a Google OAuth2 access token
 * using built-in node:crypto RS256 signing (zero external dependencies).
 */
export async function getFirestoreAccessToken(creds: ParsedFirebaseCreds): Promise<string> {
  const nowMs = Date.now();
  if (
    cachedAccessToken &&
    cachedAccessToken.clientEmail === creds.clientEmail &&
    cachedAccessToken.expiresAtMs > nowMs + 60_000
  ) {
    return cachedAccessToken.token;
  }

  const iat = Math.floor(nowMs / 1000);
  const exp = iat + 3600;
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: creds.clientEmail,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token',
      exp,
      iat,
    })
  );

  const signingInput = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(creds.privateKey));
  const assertion = `${signingInput}.${signature}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => '');
    throw new Error(`Google OAuth2 驗證失敗 (${tokenRes.status}): ${errText.slice(0, 160)}`);
  }

  const tokenJson = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  if (!tokenJson.access_token) {
    throw new Error('Google OAuth2 未回傳 access_token');
  }

  cachedAccessToken = {
    token: tokenJson.access_token,
    expiresAtMs: nowMs + (tokenJson.expires_in || 3600) * 1000,
    clientEmail: creds.clientEmail,
  };
  return tokenJson.access_token;
}

const TABLE_KEYS = [
  'diagnosticAttempts',
  'dailyLessons',
  'listeningAttempts',
  'speakingSessions',
  'vocabItems',
  'grammarWeaknesses',
  'immersionItems',
  'studySessions',
  'weeklyAssessments',
  'monthlyReports',
  'apiUsageLogs',
] as const;

function splitStringIntoChunks(str: string, maxLen: number): string[] {
  if (str.length <= maxLen) return [str];
  const out: string[] = [];
  for (let i = 0; i < str.length; i += maxLen) {
    out.push(str.slice(i, i + maxLen));
  }
  return out;
}

function firestoreDocBase(projectId: string): string {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents`;
}

interface FirestoreDocument {
  name?: string;
  fields?: Record<string, { stringValue?: string; integerValue?: string }>;
}

/**
 * Hydrates local SQLite from Firebase Firestore on cold start (critical for Render free tier
 * and multi-device sync). Safe no-op when Firebase is not configured.
 */
export async function ensureCloudHydrated(forceRefresh = false): Promise<void> {
  const creds = parseFirebaseCredentials();
  if (!creds) return;

  if (hydratedOnce && !forceRefresh) return;
  if (hydratingPromise && !forceRefresh) return hydratingPromise;

  hydratingPromise = (async () => {
    try {
      const token = await getFirestoreAccessToken(creds);
      const base = firestoreDocBase(creds.projectId);
      const rootUrl = `${base}/${COLLECTION_ROOT}/${LEARNER_DOC_ID}`;

      const rootRes = await fetch(rootUrl, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (rootRes.status === 404) {
        hydratedOnce = true;
        lastError = null;
        return;
      }

      if (!rootRes.ok) {
        const errTxt = await rootRes.text().catch(() => '');
        throw new Error(`讀取根文件失敗 (${rootRes.status}): ${errTxt.slice(0, 160)}`);
      }

      const rootDoc = (await rootRes.json()) as FirestoreDocument;
      const updatedAt = rootDoc.fields?.updatedAt?.stringValue || '';
      const profileJson = rootDoc.fields?.profileJson?.stringValue || '';

      if (!forceRefresh && cachedRemoteVersion && updatedAt === cachedRemoteVersion) {
        hydratedOnce = true;
        return;
      }

      if (!profileJson) {
        hydratedOnce = true;
        return;
      }

      const tablesRes = await fetch(`${rootUrl}/tables?pageSize=200`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!tablesRes.ok) {
        const errTxt = await tablesRes.text().catch(() => '');
        throw new Error(`讀取資料表失敗 (${tablesRes.status}): ${errTxt.slice(0, 160)}`);
      }

      const tablesJson = (await tablesRes.json()) as { documents?: FirestoreDocument[] };
      const chunksByTable = new Map<string, Array<{ idx: number; jsonPart: string }>>();

      for (const doc of tablesJson.documents || []) {
        const tableKey = doc.fields?.tableKey?.stringValue;
        const jsonPart = doc.fields?.jsonPart?.stringValue;
        const idx = Number(doc.fields?.chunkIndex?.integerValue || '0');
        if (!tableKey || typeof jsonPart !== 'string') continue;
        const list = chunksByTable.get(tableKey) || [];
        list.push({ idx, jsonPart });
        chunksByTable.set(tableKey, list);
      }

      const payload: Record<string, unknown> = {
        schemaVersion: Number(rootDoc.fields?.schemaVersion?.integerValue || '1'),
        app: rootDoc.fields?.app?.stringValue || 'nihongo-lab',
        exportedAt: updatedAt || new Date().toISOString(),
        profile: JSON.parse(profileJson),
      };

      for (const key of TABLE_KEYS) {
        const parts = (chunksByTable.get(key) || [])
          .sort((a, b) => a.idx - b.idx)
          .map((p) => p.jsonPart)
          .join('');
        payload[key] = parts ? JSON.parse(parts) : [];
      }

      importFullBackup(payload);
      cachedRemoteVersion = updatedAt || new Date().toISOString();
      lastSyncedAt = cachedRemoteVersion;
      hydratedOnce = true;
      lastError = null;
    } catch (err) {
      lastError = `Firebase 讀取失敗：${err instanceof Error ? err.message : '未知錯誤'}`;
    } finally {
      hydratingPromise = null;
    }
  })();

  return hydratingPromise;
}

/**
 * Persists current SQLite database state to Firebase Firestore via official REST batch commit
 * using chunked table documents (supports >1MB cleanly within free Spark tier).
 */
export async function syncLocalToCloud(): Promise<{ ok: boolean; error?: string }> {
  const creds = parseFirebaseCredentials();
  if (!creds) {
    return { ok: false, error: 'Firebase 尚未設定' };
  }

  try {
    const token = await getFirestoreAccessToken(creds);
    const backup = exportFullBackup();
    const nowIso = new Date().toISOString();
    const docPrefix = `projects/${creds.projectId}/databases/(default)/documents`;
    const rootDocName = `${docPrefix}/${COLLECTION_ROOT}/${LEARNER_DOC_ID}`;

    const writes: Array<Record<string, unknown>> = [
      {
        update: {
          name: rootDocName,
          fields: {
            schemaVersion: { integerValue: '1' },
            app: { stringValue: 'nihongo-lab' },
            updatedAt: { stringValue: nowIso },
            profileJson: { stringValue: JSON.stringify(backup.profile) },
          },
        },
      },
    ];

    for (const key of TABLE_KEYS) {
      const jsonStr = JSON.stringify(backup[key] || []);
      const chunks = splitStringIntoChunks(jsonStr, MAX_CHUNK_BYTES);
      chunks.forEach((part, idx) => {
        writes.push({
          update: {
            name: `${rootDocName}/tables/${key}__${idx}`,
            fields: {
              tableKey: { stringValue: key },
              chunkIndex: { integerValue: String(idx) },
              totalChunks: { integerValue: String(chunks.length) },
              jsonPart: { stringValue: part },
              updatedAt: { stringValue: nowIso },
            },
          },
        });
      });
    }

    const commitRes = await fetch(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(creds.projectId)}/databases/(default)/documents:commit`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ writes }),
      }
    );

    if (!commitRes.ok) {
      const errTxt = await commitRes.text().catch(() => '');
      throw new Error(`Firestore 寫入失敗 (${commitRes.status}): ${errTxt.slice(0, 180)}`);
    }

    cachedRemoteVersion = nowIso;
    lastSyncedAt = nowIso;
    hydratedOnce = true;
    lastError = null;
    return { ok: true };
  } catch (err) {
    const msg = `Firebase 同步寫入失敗：${err instanceof Error ? err.message : '未知錯誤'}`;
    lastError = msg;
    return { ok: false, error: msg };
  }
}

export function resetCloudSyncStateForTesting(): void {
  hydratedOnce = false;
  hydratingPromise = null;
  lastSyncedAt = null;
  lastError = null;
  cachedRemoteVersion = null;
  cachedAccessToken = null;
}
