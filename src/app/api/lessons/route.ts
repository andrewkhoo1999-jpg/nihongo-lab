import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getLatestUnfinishedLesson,
  getTodayStudySummary,
  listAllLessonHistory,
  listRecentLessons,
} from '@/lib/db/repositories';
import {
  DuplicateLessonBlockedError,
  generateOrLoadDailyLesson,
} from '@/lib/services/lesson-generator';
import { DailyDurationSchema, ZoneSchema } from '@/lib/types';
import { CURRICULUM_TOPICS } from '@/lib/curriculum/topics';
import { persistToCloudIfConfigured, prepareApiRequest } from '@/lib/api-guard';

export const runtime = 'nodejs';

const CreateLessonSchema = z.object({
  durationMinutes: DailyDurationSchema.optional(),
  zone: ZoneSchema.optional(),
  topicId: z.string().optional(),
  forceNew: z.boolean().optional(),
  allowRepeatFallback: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  const recent = listRecentLessons(14);
  const unfinished = getLatestUnfinishedLesson();
  const todaySummary = getTodayStudySummary();
  const history = listAllLessonHistory();
  return NextResponse.json({
    ok: true,
    unfinished,
    recent,
    todaySummary,
    studiedTopicIds: history.studiedTopicIds,
    topics: CURRICULUM_TOPICS,
  });
}

export async function POST(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = CreateLessonSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message || '無效的課程請求參數' },
        { status: 400 }
      );
    }

    const result = await generateOrLoadDailyLesson(parsed.data);
    if (!result.fromCache) {
      await persistToCloudIfConfigured();
    }
    return NextResponse.json({
      ok: true,
      lesson: result.lesson,
      fromCache: result.fromCache,
      aiNoteZh: result.aiNoteZh,
    });
  } catch (err) {
    if (err instanceof DuplicateLessonBlockedError) {
      return NextResponse.json(
        { ok: false, duplicateBlocked: true, error: err.message },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : '生成課程失敗' },
      { status: 500 }
    );
  }
}
