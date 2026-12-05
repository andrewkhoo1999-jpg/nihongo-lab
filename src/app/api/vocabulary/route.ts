import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  countDueVocab,
  deleteVocabItem,
  getOrCreateProfile,
  listVocabItems,
  upsertVocabItem,
} from '@/lib/db/repositories';
import {
  computeAllowedNewExpressionsToday,
  selectNextReviewTask,
} from '@/lib/engine/srs';
import { persistToCloudIfConfigured, prepareApiRequest } from '@/lib/api-guard';

export const runtime = 'nodejs';

const CreateVocabSchema = z.object({
  expressionJa: z.string().min(1),
  readingHiragana: z.string().min(1),
  meaningZh: z.string().min(1),
  exampleJa: z.string().default(''),
  exampleReading: z.string().default(''),
  exampleZh: z.string().default(''),
  contextNoteZh: z.string().default(''),
  register: z.enum(['casual', 'polite', 'keigo', 'neutral']).default('neutral'),
  sourceType: z
    .enum([
      'daily_listening',
      'daily_speaking',
      'missed_sentence',
      'speaking_error',
      'immersion_media',
      'manual',
      'knowledge_gap',
    ])
    .default('manual'),
  sourceLabel: z.string().default('手動儲存'),
});

export async function GET(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  const profile = getOrCreateProfile();
  const items = listVocabItems();
  const nowIso = new Date().toISOString();
  const dueCount = countDueVocab(nowIso);
  const intakePolicy = computeAllowedNewExpressionsToday(
    profile.dailyNewExpressionsLimit,
    dueCount
  );

  const enriched = items.map((item) => ({
    ...item,
    isDue: item.nextReviewAt <= nowIso,
    recommendedTask: selectNextReviewTask(item, nowIso),
  }));

  return NextResponse.json({
    ok: true,
    items: enriched,
    dueCount,
    intakePolicy,
  });
}

export async function POST(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const parsed = CreateVocabSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message || '詞彙格式錯誤' },
        { status: 400 }
      );
    }

    const result = upsertVocabItem(parsed.data);
    await persistToCloudIfConfigured();
    return NextResponse.json({
      ok: true,
      item: result.item,
      created: result.created,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : '儲存詞彙失敗' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  const id = req.nextUrl.searchParams.get('id');
  if (!id) {
    return NextResponse.json({ ok: false, error: '缺少詞彙 id' }, { status: 400 });
  }
  deleteVocabItem(id);
  await persistToCloudIfConfigured();
  return NextResponse.json({ ok: true });
}
