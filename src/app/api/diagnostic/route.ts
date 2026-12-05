import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { DIAGNOSTIC_TASKS } from '@/lib/curriculum/diagnostic-bank';
import {
  getLatestDiagnosticAttempt,
  getOrCreateProfile,
  saveDiagnosticAttempt,
  updateProfile,
} from '@/lib/db/repositories';
import { scoreDiagnostic } from '@/lib/services/assessment-service';
import { persistToCloudIfConfigured, prepareApiRequest } from '@/lib/api-guard';

export const runtime = 'nodejs';

const DiagnosticActionSchema = z.object({
  action: z.enum(['save_progress', 'complete', 'skip']),
  currentStep: z.number().int().min(0).max(DIAGNOSTIC_TASKS.length).optional(),
  answers: z
    .record(
      z.string(),
      z.object({
        selectedIndex: z.number().int().optional(),
        selfRatingPct: z.number().min(0).max(100).optional(),
        spokenTextJa: z.string().optional(),
        retellingNote: z.string().optional(),
      })
    )
    .optional(),
});

export async function GET(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  const profile = getOrCreateProfile();
  const attempt = getLatestDiagnosticAttempt();
  return NextResponse.json({
    ok: true,
    tasks: DIAGNOSTIC_TASKS,
    profile,
    attempt,
  });
}

export async function POST(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const parsed = DiagnosticActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message || '無效的診斷資料' },
        { status: 400 }
      );
    }

    const existing = getLatestDiagnosticAttempt();
    const now = new Date().toISOString();
    const id = existing && existing.status === 'in_progress' ? existing.id : `diag-${crypto.randomUUID()}`;

    if (parsed.data.action === 'skip') {
      updateProfile({
        diagnosticStatus: 'skipped',
        currentZone: 'zone2',
        reinforcementZone: 'zone1',
        challengeZone: 'zone3',
      });
      await persistToCloudIfConfigured();
      return NextResponse.json({
        ok: true,
        profile: getOrCreateProfile(),
        messageZh: '已略過初始診斷，預設從 Zone 2 Normal Native 開始，之後隨時可回到診斷頁補測。',
      });
    }

    const mergedAnswers = {
      ...(existing?.answers || {}),
      ...(parsed.data.answers || {}),
    };

    if (parsed.data.action === 'save_progress') {
      const step = parsed.data.currentStep ?? existing?.currentStep ?? 0;
      saveDiagnosticAttempt({
        id,
        status: 'in_progress',
        currentStep: step,
        answers: mergedAnswers,
        results: null,
        startedAt: existing?.startedAt || now,
        completedAt: null,
      });
      const profile = updateProfile({
        diagnosticStatus: 'in_progress',
        diagnosticProgressStep: step,
      });
      await persistToCloudIfConfigured();
      return NextResponse.json({ ok: true, profile, savedStep: step });
    }

    // Complete diagnostic
    const scored = scoreDiagnostic({
      answers: mergedAnswers as Record<
        string,
        { selectedIndex?: number; selfRatingPct?: number; spokenTextJa?: string }
      >,
    });

    saveDiagnosticAttempt({
      id,
      status: 'completed',
      currentStep: DIAGNOSTIC_TASKS.length,
      answers: mergedAnswers,
      results: scored,
      startedAt: existing?.startedAt || now,
      completedAt: now,
    });

    const profile = updateProfile({
      diagnosticStatus: 'completed',
      diagnosticProgressStep: DIAGNOSTIC_TASKS.length,
      skillBaselines: scored.baselines,
      currentZone: scored.recommendedPrimaryZone,
      reinforcementZone: scored.reinforcementZone,
      challengeZone: scored.challengeZone,
    });

    await persistToCloudIfConfigured();

    return NextResponse.json({
      ok: true,
      profile,
      results: scored,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : '診斷提交失敗' },
      { status: 500 }
    );
  }
}
