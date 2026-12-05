import { NextResponse } from 'next/server';
import {
  buildMonthlyCapabilityReport,
  buildProgressAnalytics,
} from '@/lib/services/assessment-service';

export const runtime = 'nodejs';

export async function GET() {
  return NextResponse.json({
    ok: true,
    analytics: buildProgressAnalytics(),
    monthlyReport: buildMonthlyCapabilityReport(),
  });
}
