import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  deleteImmersionItem,
  getImmersionItemById,
  saveImmersionItem,
} from '@/lib/db/repositories';
import { persistToCloudIfConfigured, prepareApiRequest } from '@/lib/api-guard';

export const runtime = 'nodejs';

const PatchImmersionSchema = z.object({
  missedSegmentIds: z.array(z.string()).optional(),
  unassistedComprehensionPct: z.number().min(0).max(100).nullable().optional(),
  notesZh: z.string().optional(),
  progressPct: z.number().min(0).max(100).optional(),
});

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  const { id } = await context.params;
  const item = getImmersionItemById(id);
  if (!item) {
    return NextResponse.json({ ok: false, error: '找不到此媒體項目' }, { status: 404 });
  }
  return NextResponse.json({ ok: true, item });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  const { id } = await context.params;
  const existing = getImmersionItemById(id);
  if (!existing) {
    return NextResponse.json({ ok: false, error: '找不到此媒體項目' }, { status: 404 });
  }
  const body = await req.json();
  const parsed = PatchImmersionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message || '更新格式錯誤' },
      { status: 400 }
    );
  }

  const updated = saveImmersionItem({
    ...existing,
    ...parsed.data,
    updatedAt: new Date().toISOString(),
  });
  await persistToCloudIfConfigured();
  return NextResponse.json({ ok: true, item: updated });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  const { id } = await context.params;
  deleteImmersionItem(id);
  await persistToCloudIfConfigured();
  return NextResponse.json({ ok: true });
}
