import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getOrCreateProfile,
  getSpeakingSession,
  recordStudySession,
  saveSpeakingSession,
} from '@/lib/db/repositories';
import { SpeakingTurnSchema, ZoneSchema } from '@/lib/types';
import { evaluateSpeakingPerformance } from '@/lib/services/feedback-evaluator';
import { persistToCloudIfConfigured, prepareApiRequest } from '@/lib/api-guard';

export const runtime = 'nodejs';

const EvaluateRequestSchema = z.object({
  sessionId: z.string().optional(),
  practiceType: z.enum(['roleplay', 'instant_response', 'retelling', 'free_speaking']),
  zone: ZoneSchema,
  scenarioTitleZh: z.string().min(1),
  userGoalZh: z.string().min(1),
  expectedRegister: z.string().default('polite'),
  turns: z.array(SpeakingTurnSchema).min(1),
  durationSeconds: z.number().int().min(0).default(120),
});

export async function POST(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const parsed = EvaluateRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message || '回饋請求格式錯誤' },
        { status: 400 }
      );
    }

    const profile = getOrCreateProfile();
    const evalRes = await evaluateSpeakingPerformance({
      practiceType: parsed.data.practiceType,
      zone: parsed.data.zone,
      scenarioTitleZh: parsed.data.scenarioTitleZh,
      userGoalZh: parsed.data.userGoalZh,
      expectedRegister: parsed.data.expectedRegister,
      turns: parsed.data.turns,
      immersionMode: profile.immersionMode,
    });

    if (!evalRes.ok) {
      return NextResponse.json(
        {
          ok: false,
          code: evalRes.code,
          error: evalRes.messageZh,
        },
        { status: evalRes.code === 'unconfigured' || evalRes.code === 'budget_exceeded' ? 503 : 500 }
      );
    }

    if (parsed.data.sessionId) {
      const existing = getSpeakingSession(parsed.data.sessionId);
      if (existing) {
        saveSpeakingSession({
          ...existing,
          turns: parsed.data.turns,
          feedback: evalRes.feedback,
          taskCompleted: evalRes.feedback.taskCompleted,
          durationSeconds: parsed.data.durationSeconds,
          status: 'completed',
          completedAt: new Date().toISOString(),
        });
        recordStudySession({
          moduleType: 'speaking',
          lessonId: existing.lessonId,
          zone: existing.zone,
          durationSeconds: parsed.data.durationSeconds,
        });
      }
    }

    await persistToCloudIfConfigured();
    return NextResponse.json({
      ok: true,
      feedback: evalRes.feedback,
      provider: evalRes.provider,
      model: evalRes.model,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : '口說回饋評估失敗' },
      { status: 500 }
    );
  }
}
