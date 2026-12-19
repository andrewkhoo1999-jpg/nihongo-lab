import { z } from 'zod';
import type {
  CorrectionMode,
  SpeakingMode,
  SpeakingScenario,
  SpeakingTurn,
  Zone,
} from '@/lib/types';
import { ZONE_METADATA } from '@/lib/types';
import { generateStructuredJson } from '@/lib/ai/providers/llm';
import { buildLearnerContextSummary } from './learner-context';
import {
  sanitizeChineseLoanwordsInJapanese,
  toAccurateHiragana,
} from '@/lib/japanese/reading';

const AiTurnResponseSchema = z.preprocess(
  (input) => {
    if (input && typeof input === 'object' && !Array.isArray(input)) {
      const obj = input as Record<string, unknown>;
      if (!obj.replyJa) {
        const alt = obj.reply || obj.responseJa || obj.textJa || obj.messageJa || obj.response;
        if (typeof alt === 'string' && alt.trim()) {
          return { ...obj, replyJa: alt.trim() };
        }
      }
    }
    return input;
  },
  z.object({
    replyJa: z.string().min(1),
    furiganaJa: z.string().default(''),
    translationZh: z.string().default(''),
    immediateNoteZh: z.string().optional(),
    guidedHintKeywordsJa: z.array(z.string()).default([]),
    shouldWrapUp: z.boolean().default(false),
  })
);

export type ConversationTurnResult =
  | {
      ok: true;
      aiTurn: SpeakingTurn;
      guidedHintKeywordsJa: string[];
      shouldWrapUp: boolean;
      provider: string;
      model: string;
    }
  | {
      ok: false;
      code: 'unconfigured' | 'budget_exceeded' | 'provider_error' | 'validation_error';
      messageZh: string;
    };

/**
 * Generates the next natural Japanese roleplay reply from an LLM provider.
 * NEVER fabricates canned fake replies when LLM_API_KEY is missing or over budget.
 */
export async function generateConversationTurn(params: {
  scenario: SpeakingScenario;
  zone: Zone;
  mode: SpeakingMode;
  correctionMode: CorrectionMode;
  immersionMode: boolean;
  turns: SpeakingTurn[];
  userTextJa: string;
}): Promise<ConversationTurnResult> {
  const userTurnCount = params.turns.filter((t) => t.speaker === 'user').length;
  const remainingTurns = Math.max(0, params.scenario.targetTurns - userTurnCount);

  const modeRules =
    params.mode === 'guided'
      ? 'Guided Conversation: Speak clearly and naturally; provide 2-3 short Japanese keyword hints in guidedHintKeywordsJa (never full scripted sentences to read).'
      : params.mode === 'challenge'
        ? 'Challenge Conversation: Natural brisk pace, introduce a realistic mild twist, clarification, or unexpected follow-up question; keep hints empty.'
        : 'Natural Conversation (default): Authentic Japanese native conversation with organic follow-up questions; no scripted answers.';

  const correctionRule =
    params.correctionMode === 'immediate'
      ? 'Immediate correction enabled: include a concise Traditional Chinese (or Japanese if immersionMode=true) note in immediateNoteZh ONLY if there was a genuine grammar/register issue or a notably more natural phrasing.'
      : 'End-of-session feedback mode (default): Do NOT interrupt the conversation with grammar corrections unless a misunderstanding blocks communication. Leave immediateNoteZh empty unless clarification is needed.';

  const systemPrompt = [
    `You are playing the role of: ${params.scenario.aiRoleJa} (${params.scenario.aiRoleZh}).`,
    `Register: ${params.scenario.register}. Target difficulty: ${ZONE_METADATA[params.zone].code} (${ZONE_METADATA[params.zone].nameEn}).`,
    modeRules,
    correctionRule,
    'Respond naturally in 100% authentic Japanese inside replyJa (1-3 spoken sentences, realistic conversational rhythm). NEVER include Chinese words or Chinese loanword translations in replyJa (e.g. ALWAYS write リキュール not 利口酒, カクテル not 雞尾酒, チーズ not 起司, メニュー not 菜單).',
    'Ask meaningful follow-up questions, handle realistic changes/options/clarifications, and gently steer toward wrapping up the task when remainingTurns <= 1.',
    'Return ONLY a single compact valid JSON object matching: { "replyJa": "...", "translationZh": "...", "immediateNoteZh": "...", "guidedHintKeywordsJa": [], "shouldWrapUp": false }. Do NOT include furiganaJa (computed server-side).',
  ].join('\n');

  const compactHistory = params.turns.slice(-10).map((t) => ({
    speaker: t.speaker,
    textJa: t.textJa,
  }));

  const userPrompt = JSON.stringify({
    scenario: {
      titleJa: params.scenario.titleJa,
      userGoalJa: params.scenario.userGoalJa,
      twistHintsZh: params.scenario.twistHintsZh,
      targetTurns: params.scenario.targetTurns,
    },
    currentUserTurnCount: userTurnCount,
    remainingTurns,
    immersionMode: params.immersionMode,
    learnerSummary: buildLearnerContextSummary().activeGrammarWeaknesses,
    conversationHistory: compactHistory,
    latestUserUtteranceJa: params.userTextJa,
  });

  const res = await generateStructuredJson({
    systemPrompt,
    userPrompt,
    schema: AiTurnResponseSchema,
    temperature: 0.7,
    maxTokens: 1100,
    fastMode: true,
    timeoutMs: 18_000,
  });

  if (!res.ok) {
    // Graceful recovery:
    // 1) If the live LLM returned truncated JSON (e.g. {"replyJa": "はい、まだ間に合いますよ！...), extract replyJa cleanly.
    // 2) If the live LLM replied in natural Japanese plain text instead of JSON, preserve that genuine reply.
    const raw = (res.rawText || '').trim();
    let recoveredJa = '';
    if (res.code === 'validation_error' && raw) {
      const jsonFieldMatch = raw.match(
        /"(?:replyJa|reply|responseJa|textJa|messageJa)"\s*:\s*"((?:[^"\\]|\\.)+)"?/
      );
      if (jsonFieldMatch?.[1]) {
        recoveredJa = jsonFieldMatch[1]
          .replace(/\\n/g, ' ')
          .replace(/\\"/g, '"')
          .trim();
      } else if (
        raw.length >= 2 &&
        raw.length <= 500 &&
        /[\u3040-\u309F\u30A0-\u30FF]/.test(raw) &&
        !raw.startsWith('{')
      ) {
        recoveredJa = raw;
      }
    }

    if (recoveredJa && /[\u3040-\u309F\u30A0-\u30FF]/.test(recoveredJa)) {
      const cleanJa = sanitizeChineseLoanwordsInJapanese(recoveredJa);
      const accurateFurigana = await toAccurateHiragana(cleanJa);
      return {
        ok: true,
        aiTurn: {
          id: `turn-ai-${Date.now()}`,
          speaker: 'ai',
          textJa: cleanJa,
          furiganaJa: accurateFurigana,
          translationZh: '（本次為 AI 即時日文回覆）',
          timestamp: new Date().toISOString(),
        },
        guidedHintKeywordsJa: [],
        shouldWrapUp: remainingTurns <= 1,
        provider: res.provider || 'gemini',
        model: res.model || 'fallback',
      };
    }
    return res;
  }

  const cleanReplyJa = sanitizeChineseLoanwordsInJapanese(res.data.replyJa);
  const accurateFurigana = await toAccurateHiragana(cleanReplyJa);

  return {
    ok: true,
    aiTurn: {
      id: `turn-ai-${Date.now()}`,
      speaker: 'ai',
      textJa: cleanReplyJa,
      furiganaJa: accurateFurigana,
      translationZh: res.data.translationZh,
      immediateNoteZh: res.data.immediateNoteZh,
      timestamp: new Date().toISOString(),
    },
    guidedHintKeywordsJa: res.data.guidedHintKeywordsJa || [],
    shouldWrapUp: res.data.shouldWrapUp || remainingTurns <= 1,
    provider: res.provider,
    model: res.model,
  };
}
