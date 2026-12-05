import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  listListeningAttempts,
  saveListeningAttempt,
  upsertGrammarWeakness,
} from '@/lib/db/repositories';
import { ZoneSchema } from '@/lib/types';
import { persistToCloudIfConfigured, prepareApiRequest } from '@/lib/api-guard';

export const runtime = 'nodejs';

const ListeningAttemptInputSchema = z.object({
  id: z.string().optional(),
  lessonId: z.string().nullable().optional(),
  materialId: z.string().min(1),
  topicId: z.string().min(1),
  zone: ZoneSchema,
  sourceType: z.string().default('curated_builtin'),
  firstBlindSelfRating: z.number().min(0).max(100),
  firstBlindAccuracy: z.number().min(0).max(100),
  relistenSelfRating: z.number().min(0).max(100).nullable().optional(),
  postTranscriptSelfRating: z.number().min(0).max(100).nullable().optional(),
  postTranscriptAccuracy: z.number().min(0).max(100).nullable().optional(),
  retellingTranscript: z.string().nullable().optional(),
  retellingScore: z.number().min(0).max(100).nullable().optional(),
  missedSegmentIds: z.array(z.string()).default([]),
  missedGrammarNotes: z
    .array(
      z.object({
        patternJa: z.string(),
        titleZh: z.string(),
        explanationZh: z.string(),
        exampleJa: z.string(),
        exampleReading: z.string(),
        exampleZh: z.string(),
      })
    )
    .optional(),
  answers: z
    .array(z.object({ questionId: z.string(), answer: z.string(), correct: z.boolean() }))
    .default([]),
  durationSeconds: z.number().int().min(0).default(0),
});

export async function GET(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  return NextResponse.json({ ok: true, attempts: listListeningAttempts(50) });
}

export async function POST(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const parsed = ListeningAttemptInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message || '聽力紀錄格式錯誤' },
        { status: 400 }
      );
    }

    const record = saveListeningAttempt({
      id: parsed.data.id,
      lessonId: parsed.data.lessonId ?? null,
      materialId: parsed.data.materialId,
      topicId: parsed.data.topicId,
      zone: parsed.data.zone,
      sourceType: parsed.data.sourceType,
      firstBlindSelfRating: parsed.data.firstBlindSelfRating,
      firstBlindAccuracy: parsed.data.firstBlindAccuracy,
      relistenSelfRating: parsed.data.relistenSelfRating ?? null,
      postTranscriptSelfRating: parsed.data.postTranscriptSelfRating ?? null,
      postTranscriptAccuracy: parsed.data.postTranscriptAccuracy ?? null,
      retellingTranscript: parsed.data.retellingTranscript ?? null,
      retellingScore: parsed.data.retellingScore ?? null,
      missedSegmentIds: parsed.data.missedSegmentIds,
      answers: parsed.data.answers,
      durationSeconds: parsed.data.durationSeconds,
    });

    // If user marked missed segments and grammar notes exist, feed into personal grammar weakness graph
    if (parsed.data.missedSegmentIds.length > 0 && parsed.data.missedGrammarNotes) {
      for (const g of parsed.data.missedGrammarNotes) {
        upsertGrammarWeakness({
          patternJa: g.patternJa,
          titleZh: g.titleZh,
          category: 'listening_gap',
          explanationZh: g.explanationZh,
          naturalExampleJa: g.exampleJa,
          naturalExampleReading: g.exampleReading,
          naturalExampleZh: g.exampleZh,
        });
      }
    }

    await persistToCloudIfConfigured();
    return NextResponse.json({ ok: true, attempt: record });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : '儲存聽力紀錄失敗' },
      { status: 500 }
    );
  }
}
