import { NextRequest, NextResponse } from 'next/server';
import { importFullBackup } from '@/lib/db/repositories';
import { persistToCloudIfConfigured, prepareApiRequest } from '@/lib/api-guard';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const result = importFullBackup(body);
    await persistToCloudIfConfigured();
    return NextResponse.json({
      ok: true,
      ...result,
      messageZh: '已完整還原備份資料並同步至雲端。',
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : '備份還原失敗' },
      { status: 400 }
    );
  }
}
