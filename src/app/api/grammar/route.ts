import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getGrammarWeaknessById,
  listGrammarWeaknesses,
  recordStudySession,
  saveGrammarWeakness,
  upsertGrammarWeakness,
} from '@/lib/db/repositories';
import { recordGrammarPracticeOutcome } from '@/lib/engine/grammar-graph';
import { persistToCloudIfConfigured, prepareApiRequest } from '@/lib/api-guard';

export const runtime = 'nodejs';

const GrammarActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('add'),
    patternJa: z.string().min(1),
    titleZh: z.string().min(1),
    category: z.enum([
      'conditional_causal',
      'colloquial_ellipsis',
      'register_keigo',
      'grammar_confusion',
      'pattern_overuse',
      'listening_gap',
      'speaking_error',
    ]),
    explanationZh: z.string().min(1),
    naturalExampleJa: z.string().min(1),
    naturalExampleReading: z.string().min(1),
    naturalExampleZh: z.string().min(1),
  }),
  z.object({
    action: z.literal('practice'),
    id: z.string().min(1),
    succeeded: z.boolean(),
    contextTag: z.string().default('grammar_review'),
  }),
]);

export async function GET(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  return NextResponse.json({ ok: true, items: listGrammarWeaknesses() });
}

export async function POST(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const parsed = GrammarActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message || '文法弱點資料格式錯誤' },
        { status: 400 }
      );
    }

    if (parsed.data.action === 'add') {
      const item = upsertGrammarWeakness({
        patternJa: parsed.data.patternJa,
        titleZh: parsed.data.titleZh,
        category: parsed.data.category,
        explanationZh: parsed.data.explanationZh,
        naturalExampleJa: parsed.data.naturalExampleJa,
        naturalExampleReading: parsed.data.naturalExampleReading,
        naturalExampleZh: parsed.data.naturalExampleZh,
      });
      await persistToCloudIfConfigured();
      return NextResponse.json({ ok: true, item });
    }

    const existing = getGrammarWeaknessById(parsed.data.id);
    if (!existing) {
      return NextResponse.json({ ok: false, error: '找不到此文法弱點紀錄' }, { status: 404 });
    }
    const updated = recordGrammarPracticeOutcome(
      existing,
      parsed.data.succeeded,
      parsed.data.contextTag
    );
    saveGrammarWeakness(updated);
    recordStudySession({ moduleType: 'review', durationSeconds: 30 });
    await persistToCloudIfConfigured();

    return NextResponse.json({ ok: true, item: updated });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : '操作失敗' },
      { status: 500 }
    );
  }
}
