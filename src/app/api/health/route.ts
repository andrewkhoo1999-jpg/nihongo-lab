import { NextResponse } from 'next/server';
import { getPublicCapabilities } from '@/lib/ai/config';
import { getBudgetStatus } from '@/lib/ai/budget';

export const runtime = 'nodejs';

export async function GET() {
  return NextResponse.json({
    ok: true,
    capabilities: getPublicCapabilities(),
    budget: getBudgetStatus(),
  });
}
