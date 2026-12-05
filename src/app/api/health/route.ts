import { NextRequest, NextResponse } from 'next/server';
import { getPublicCapabilities } from '@/lib/ai/config';
import { getBudgetStatus } from '@/lib/ai/budget';
import { ensureCloudHydrated, getCloudSyncStatus } from '@/lib/db/firestore-sync';
import { isPinProtectionEnabled, verifyPinRequest } from '@/lib/auth/pin';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const authenticated = verifyPinRequest(req);
  if (authenticated) {
    await ensureCloudHydrated(false);
  }
  return NextResponse.json({
    ok: true,
    pinRequired: isPinProtectionEnabled(),
    authenticated,
    capabilities: getPublicCapabilities(),
    budget: authenticated ? getBudgetStatus() : null,
    cloudSync: getCloudSyncStatus(),
  });
}
