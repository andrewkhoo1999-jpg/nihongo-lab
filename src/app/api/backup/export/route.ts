import { NextRequest, NextResponse } from 'next/server';
import { exportFullBackup, todayDateKey } from '@/lib/db/repositories';
import { prepareApiRequest } from '@/lib/api-guard';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  const backup = exportFullBackup();
  const filename = `nihongo-lab-backup-${todayDateKey()}.json`;
  return new NextResponse(JSON.stringify(backup, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}
