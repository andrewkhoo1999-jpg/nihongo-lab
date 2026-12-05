import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getVocabById,
  recordStudySession,
  saveVocabItem,
} from '@/lib/db/repositories';
import { VocabDimensionKeySchema } from '@/lib/types';
import { updateVocabDimension } from '@/lib/engine/srs';
import { persistToCloudIfConfigured, prepareApiRequest } from '@/lib/api-guard';

export const runtime = 'nodejs';

const ReviewVocabSchema = z.object({
  dimension: VocabDimensionKeySchema,
  quality: z.enum(['again', 'hard', 'good', 'easy']),
  contextTag: z.string().default('review_session'),
  durationSeconds: z.number().int().min(0).default(20),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  const { id } = await context.params;
  const existing = getVocabById(id);
  if (!existing) {
    return NextResponse.json({ ok: false, error: '找不到此詞彙項目' }, { status: 404 });
  }

  const body = await req.json();
  const parsed = ReviewVocabSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message || '複習資料格式錯誤' },
      { status: 400 }
    );
  }

  const updated = updateVocabDimension(
    existing,
    parsed.data.dimension,
    parsed.data.quality,
    parsed.data.contextTag
  );
  saveVocabItem(updated);

  if (parsed.data.durationSeconds > 0) {
    recordStudySession({
      moduleType: 'review',
      durationSeconds: parsed.data.durationSeconds,
    });
  }

  await persistToCloudIfConfigured();
  return NextResponse.json({ ok: true, item: updated });
}
