import { NextRequest, NextResponse } from 'next/server';
import { importFullBackup } from '@/lib/db/repositories';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const result = importFullBackup(body);
    return NextResponse.json({
      ok: true,
      ...result,
      messageZh: '已完整還原備份資料。',
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : '備份還原失敗' },
      { status: 400 }
    );
  }
}
