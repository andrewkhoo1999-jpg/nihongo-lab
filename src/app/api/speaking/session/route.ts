import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  listSpeakingSessions,
  recordStudySession,
  saveSpeakingSession,
} from '@/lib/db/repositories';
import {
  CorrectionModeSchema,
  SpeakingModeSchema,
  SpeakingTurnSchema,
  ZoneSchema,
} from '@/lib/types';
import { persistToCloudIfConfigured, prepareApiRequest } from '@/lib/api-guard';

export const runtime = 'nodejs';

const CreateSpeakingSessionSchema = z.object({
  id: z.string().optional(),
  lessonId: z.string().nullable().optional(),
  topicId: z.string().min(1),
  zone: ZoneSchema,
  practiceType: z.enum(['roleplay', 'instant_response', 'retelling', 'free_speaking', 'shadowing']),
  mode: SpeakingModeSchema.default('natural'),
  correctionMode: CorrectionModeSchema.default('end_of_session'),
  scenario: z.record(z.string(), z.unknown()).nullable().optional(),
  turns: z.array(SpeakingTurnSchema).default([]),
  durationSeconds: z.number().int().min(0).default(0),
  status: z.enum(['in_progress', 'completed']).default('in_progress'),
});

export async function GET(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  return NextResponse.json({ ok: true, sessions: listSpeakingSessions(30) });
}

export async function POST(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const parsed = CreateSpeakingSessionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message || '口說紀錄格式錯誤' },
        { status: 400 }
      );
    }

    const now = new Date().toISOString();
    const session = saveSpeakingSession({
      id: parsed.data.id || `spk-${crypto.randomUUID()}`,
      lessonId: parsed.data.lessonId ?? null,
      topicId: parsed.data.topicId,
      zone: parsed.data.zone,
      practiceType: parsed.data.practiceType,
      mode: parsed.data.mode,
      correctionMode: parsed.data.correctionMode,
      scenario: parsed.data.scenario ?? null,
      turns: parsed.data.turns,
      feedback: null,
      taskCompleted: null,
      durationSeconds: parsed.data.durationSeconds,
      status: parsed.data.status,
      createdAt: now,
      completedAt: parsed.data.status === 'completed' ? now : null,
    });

    if (parsed.data.status === 'completed' && parsed.data.durationSeconds > 0) {
      recordStudySession({
        moduleType: parsed.data.practiceType === 'shadowing' ? 'shadowing' : 'speaking',
        lessonId: session.lessonId,
        zone: session.zone,
        durationSeconds: session.durationSeconds,
      });
    }

    await persistToCloudIfConfigured();
    return NextResponse.json({ ok: true, session });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : '建立口說紀錄失敗' },
      { status: 500 }
    );
  }
}
