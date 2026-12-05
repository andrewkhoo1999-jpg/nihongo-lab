import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getLatestUnfinishedLesson,
  listRecentLessons,
} from '@/lib/db/repositories';
import { generateOrLoadDailyLesson } from '@/lib/services/lesson-generator';
import { DailyDurationSchema, ZoneSchema } from '@/lib/types';
import { CURRICULUM_TOPICS } from '@/lib/curriculum/topics';

export const runtime = 'nodejs';

const CreateLessonSchema = z.object({
  durationMinutes: DailyDurationSchema.optional(),
  zone: ZoneSchema.optional(),
  topicId: z.string().optional(),
  forceNew: z.boolean().optional(),
});

export async function GET() {
  const recent = listRecentLessons(14);
  const unfinished = getLatestUnfinishedLesson();
  return NextResponse.json({
    ok: true,
    unfinished,
    recent,
    topics: CURRICULUM_TOPICS,
  });
}

export async function POST(req: NextRequest) {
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
    return NextResponse.json({
      ok: true,
      lesson: result.lesson,
      fromCache: result.fromCache,
      aiNoteZh: result.aiNoteZh,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : '生成課程失敗' },
      { status: 500 }
    );
  }
}
