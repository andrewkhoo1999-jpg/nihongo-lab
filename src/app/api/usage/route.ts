import { NextResponse } from 'next/server';
import { listUsageSummary } from '@/lib/ai/budget';

export const runtime = 'nodejs';

export async function GET() {
  return NextResponse.json({
    ok: true,
    ...listUsageSummary(),
  });
}
