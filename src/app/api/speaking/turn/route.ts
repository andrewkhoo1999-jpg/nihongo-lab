import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getOrCreateProfile,
  getSpeakingSession,
  saveSpeakingSession,
} from '@/lib/db/repositories';
import {
  CorrectionModeSchema,
  SpeakingModeSchema,
  SpeakingScenarioSchema,
  SpeakingTurnSchema,
  ZoneSchema,
} from '@/lib/types';
import { generateConversationTurn } from '@/lib/services/conversation-engine';
import { persistToCloudIfConfigured, prepareApiRequest } from '@/lib/api-guard';

export const runtime = 'nodejs';

const SpeakingTurnRequestSchema = z.object({
  sessionId: z.string().optional(),
  scenario: SpeakingScenarioSchema,
  zone: ZoneSchema,
  mode: SpeakingModeSchema.default('natural'),
  correctionMode: CorrectionModeSchema.default('end_of_session'),
  turns: z.array(SpeakingTurnSchema),
  userTextJa: z.string().min(1),
  responseLatencyMs: z.number().optional(),
});

export async function POST(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const parsed = SpeakingTurnRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message || '對話參數格式錯誤' },
        { status: 400 }
      );
    }

    const profile = getOrCreateProfile();
    const userTurn = {
      id: `turn-user-${Date.now()}`,
      speaker: 'user' as const,
      textJa: parsed.data.userTextJa.trim(),
      timestamp: new Date().toISOString(),
      responseLatencyMs: parsed.data.responseLatencyMs,
    };

    const nextTurns = [...parsed.data.turns, userTurn];

    const result = await generateConversationTurn({
      scenario: parsed.data.scenario,
      zone: parsed.data.zone,
      mode: parsed.data.mode,
      correctionMode: parsed.data.correctionMode,
      immersionMode: profile.immersionMode,
      turns: nextTurns,
      userTextJa: userTurn.textJa,
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          ok: false,
          code: result.code,
          error: result.messageZh,
          userTurn,
        },
        { status: result.code === 'unconfigured' || result.code === 'budget_exceeded' ? 503 : 500 }
      );
    }

    const updatedTurns = [...nextTurns, result.aiTurn];
    if (parsed.data.sessionId) {
      const existing = getSpeakingSession(parsed.data.sessionId);
      if (existing) {
        saveSpeakingSession({
          ...existing,
          turns: updatedTurns,
        });
      }
    }

    // Sync to Firebase asynchronously during live turns so the user receives the AI reply immediately.
    // Completed sessions and evaluations still await full cloud persistence.
    void persistToCloudIfConfigured().catch(() => undefined);
    return NextResponse.json({
      ok: true,
      userTurn,
      aiTurn: result.aiTurn,
      guidedHintKeywordsJa: result.guidedHintKeywordsJa,
      shouldWrapUp: result.shouldWrapUp,
      provider: result.provider,
      model: result.model,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'AI 對話回覆失敗' },
      { status: 500 }
    );
  }
}
