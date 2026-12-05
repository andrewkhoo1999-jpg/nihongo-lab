import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getOrCreateProfile,
  listRecentLessons,
  listVocabItems,
  listWeeklyAssessments,
  recordStudySession,
  saveListeningAttempt,
  saveWeeklyAssessment,
  todayDateKey,
} from '@/lib/db/repositories';
import { selectCuratedBundle } from '@/lib/curriculum/seed-lessons';
import { ZoneSchema } from '@/lib/types';
import { persistToCloudIfConfigured, prepareApiRequest } from '@/lib/api-guard';

export const runtime = 'nodejs';

const SubmitWeeklySchema = z.object({
  zone: ZoneSchema,
  materialId: z.string(),
  topicId: z.string(),
  blindSelfRating: z.number().min(0).max(100),
  blindAccuracy: z.number().min(0).max(100),
  retellingTranscript: z.string().default(''),
  crossContextSentences: z.array(z.object({ vocabId: z.string(), sentenceJa: z.string() })).default([]),
  durationSeconds: z.number().int().min(0).default(900),
});

export async function GET(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  const profile = getOrCreateProfile();
  const recentTopics = listRecentLessons(10).map((l) => l.themeId);
  const unseenBundle = selectCuratedBundle(profile.currentZone, undefined, recentTopics);
  const vocabForCrossContext = listVocabItems().slice(0, 3);
  const history = listWeeklyAssessments(12);

  return NextResponse.json({
    ok: true,
    zone: profile.currentZone,
    testPackage: {
      material: unseenBundle.listening,
      unrehearsedScenario: unseenBundle.speakingScenario,
      crossContextVocab: vocabForCrossContext,
    },
    history,
  });
}

export async function POST(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const parsed = SubmitWeeklySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message || '每週檢測格式錯誤' },
        { status: 400 }
      );
    }

    const now = new Date().toISOString();
    const retellingScore =
      parsed.data.retellingTranscript.trim().length >= 30
        ? 80
        : parsed.data.retellingTranscript.trim().length >= 12
          ? 60
          : 30;

    saveListeningAttempt({
      lessonId: null,
      materialId: parsed.data.materialId,
      topicId: parsed.data.topicId,
      zone: parsed.data.zone,
      sourceType: 'weekly_assessment',
      firstBlindSelfRating: parsed.data.blindSelfRating,
      firstBlindAccuracy: parsed.data.blindAccuracy,
      relistenSelfRating: null,
      postTranscriptSelfRating: null,
      postTranscriptAccuracy: null,
      retellingTranscript: parsed.data.retellingTranscript || null,
      retellingScore,
      missedSegmentIds: [],
      answers: [],
      durationSeconds: parsed.data.durationSeconds,
    });

    const id = `wk-${crypto.randomUUID()}`;
    saveWeeklyAssessment({
      id,
      weekKey: todayDateKey(),
      zone: parsed.data.zone,
      status: 'completed',
      data: {
        ...parsed.data,
        retellingScore,
      },
      createdAt: now,
      completedAt: now,
    });

    recordStudySession({
      moduleType: 'weekly_assessment',
      zone: parsed.data.zone,
      durationSeconds: parsed.data.durationSeconds,
    });

    await persistToCloudIfConfigured();

    return NextResponse.json({
      ok: true,
      id,
      summaryZh: `每週能力檢測已完成！無字幕答題 ${parsed.data.blindAccuracy}%、自評 ${parsed.data.blindSelfRating}%，已計入 ${parsed.data.zone.toUpperCase()} 獨立評估紀錄。`,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : '儲存每週檢測失敗' },
      { status: 500 }
    );
  }
}
