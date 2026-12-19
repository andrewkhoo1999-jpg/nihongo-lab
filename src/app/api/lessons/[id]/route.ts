import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getLessonById,
  recordStudySession,
  updateLessonProgress,
} from '@/lib/db/repositories';
import { persistToCloudIfConfigured, prepareApiRequest } from '@/lib/api-guard';
import { enrichLessonReadings } from '@/lib/japanese/reading';

export const runtime = 'nodejs';

const PatchLessonSchema = z.object({
  status: z.enum(['in_progress', 'paused', 'completed']).optional(),
  currentModule: z.enum(['listening', 'vocabulary', 'shadowing', 'speaking', 'review']).optional(),
  completedModules: z.array(z.string()).optional(),
  elapsedSeconds: z.number().int().min(0).optional(),
  logDeltaSeconds: z.number().int().min(0).max(7200).optional(),
});

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  const { id } = await context.params;
  const lesson = getLessonById(id);
  if (!lesson) {
    return NextResponse.json({ ok: false, error: '找不到此課程紀錄' }, { status: 404 });
  }
  // Also auto-upgrade any previously saved AI-generated lesson with accurate IPADIC hiragana
  if (lesson.content.sourceType === 'ai_generated') {
    const enriched = await enrichLessonReadings(lesson.content);
    return NextResponse.json({ ok: true, lesson: { ...lesson, content: enriched } });
  }
  return NextResponse.json({ ok: true, lesson });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  const { id } = await context.params;
  const body = await req.json();
  const parsed = PatchLessonSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message || '無效的進度資料' },
      { status: 400 }
    );
  }

  const updated = updateLessonProgress(id, parsed.data);
  if (!updated) {
    return NextResponse.json({ ok: false, error: '找不到此課程紀錄' }, { status: 404 });
  }

  if (parsed.data.logDeltaSeconds && parsed.data.logDeltaSeconds > 0) {
    recordStudySession({
      moduleType: parsed.data.currentModule || updated.currentModule,
      lessonId: updated.id,
      zone: updated.zone,
      durationSeconds: parsed.data.logDeltaSeconds,
    });
  }

  await persistToCloudIfConfigured();
  return NextResponse.json({ ok: true, lesson: updated });
}
