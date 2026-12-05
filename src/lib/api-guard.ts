import { NextRequest, NextResponse } from 'next/server';
import { verifyPinRequest } from '@/lib/auth/pin';
import {
  ensureCloudHydrated,
  isFirebaseConfigured,
  syncLocalToCloud,
} from '@/lib/db/firestore-sync';

/**
 * Checks optional single-user PIN protection and ensures SQLite is hydrated from
 * Firebase Firestore on cold starts. Returns a 401 NextResponse if locked, or null if ready.
 */
export async function prepareApiRequest(req?: NextRequest): Promise<NextResponse | null> {
  if (req && !verifyPinRequest(req)) {
    return NextResponse.json(
      { ok: false, code: 'pin_required', error: '請先輸入個人存取密碼以解鎖學習紀錄。' },
      { status: 401 }
    );
  }
  await ensureCloudHydrated(false);
  return null;
}

/**
 * Persists mutated local SQLite state to Firebase Firestore if configured.
 * Awaited directly so Render/serverless responses never exit before cloud commit completes.
 */
export async function persistToCloudIfConfigured(): Promise<void> {
  if (!isFirebaseConfigured()) return;
  await syncLocalToCloud();
}
