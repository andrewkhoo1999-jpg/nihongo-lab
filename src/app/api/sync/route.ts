import { NextRequest, NextResponse } from 'next/server';
import {
  ensureCloudHydrated,
  getCloudSyncStatus,
  syncLocalToCloud,
} from '@/lib/db/firestore-sync';
import { verifyPinRequest } from '@/lib/auth/pin';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  if (!verifyPinRequest(req)) {
    return NextResponse.json({ ok: false, error: '需要輸入個人密碼解鎖' }, { status: 401 });
  }
  await ensureCloudHydrated(false);
  return NextResponse.json({
    ok: true,
    sync: getCloudSyncStatus(),
  });
}

export async function POST(req: NextRequest) {
  if (!verifyPinRequest(req)) {
    return NextResponse.json({ ok: false, error: '需要輸入個人密碼解鎖' }, { status: 401 });
  }
  const body = (await req.json().catch(() => ({}))) as { direction?: 'push' | 'pull' };

  if (body.direction === 'pull') {
    await ensureCloudHydrated(true);
    return NextResponse.json({
      ok: true,
      sync: getCloudSyncStatus(),
      messageZh: '已從 Firebase Firestore 重新同步最新雲端紀錄。',
    });
  }

  const res = await syncLocalToCloud();
  return NextResponse.json({
    ok: res.ok,
    sync: getCloudSyncStatus(),
    error: res.error,
    messageZh: res.ok ? '已將所有學習紀錄同步至 Firebase Firestore。' : res.error,
  });
}
