import { NextRequest, NextResponse } from 'next/server';
import {
  buildMonthlyCapabilityReport,
  buildProgressAnalytics,
} from '@/lib/services/assessment-service';
import { prepareApiRequest } from '@/lib/api-guard';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  return NextResponse.json({
    ok: true,
    analytics: buildProgressAnalytics(),
    monthlyReport: buildMonthlyCapabilityReport(),
  });
}
