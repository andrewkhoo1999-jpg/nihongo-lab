import {
  type SpeakingFeedback,
  type SpeakingScenario,
  type SpeakingTurn,
  type Zone,
  SpeakingFeedbackSchema,
} from '@/lib/types';
import { generateStructuredJson } from '@/lib/ai/providers/llm';
import { upsertGrammarWeakness } from '@/lib/db/repositories';

export type FeedbackEvaluationResult =
  | {
      ok: true;
      feedback: SpeakingFeedback;
      provider: string;
      model: string;
    }
  | {
      ok: false;
      code: 'unconfigured' | 'budget_exceeded' | 'provider_error' | 'validation_error';
      messageZh: string;
    };

/**
 * Evaluates a completed speaking session (roleplay, retelling, or free speaking)
 * using strict Zod validation and honest pronunciation disclaimers.
 */
export async function evaluateSpeakingPerformance(params: {
  practiceType: 'roleplay' | 'instant_response' | 'retelling' | 'free_speaking';
  zone: Zone;
  scenarioTitleZh: string;
  userGoalZh: string;
  expectedRegister: string;
  turns: SpeakingTurn[];
  immersionMode: boolean;
}): Promise<FeedbackEvaluationResult> {
  const userTurns = params.turns.filter((t) => t.speaker === 'user');
  if (userTurns.length === 0) {
    return {
      ok: false,
      code: 'validation_error',
      messageZh: '尚未有任何使用者口說內容，無法產生回饋。',
    };
  }

  const explainLang = params.immersionMode ? 'Japanese' : 'Traditional Chinese (繁體中文)';

  const systemPrompt = [
    'You are a senior Japanese SLA speaking coach evaluating a Malaysian learner (passed JLPT N2 100/180, aiming for natural native-like spoken Japanese).',
    `Write explanations in ${explainLang}, with Japanese examples in natural Japanese.`,
    'CRITICAL PEDAGOGICAL RULES:',
    '1. Strictly distinguish: (a) trueErrors (genuine grammatical/lexical errors), (b) unnaturalButValid (comprehensible but stiff/textbook phrasing with a more natural alternative), and (c) validPersonalExpressions (completely fine personal expressions — NEVER mark valid sentences wrong just because they differ from a textbook template).',
    '2. Assess register appropriateness (敬語 / 丁寧語 / 普通体) and whether the learner over-relied on repetitive simple patterns.',
    '3. Provide 2-3 high-value natural alternative expressions and 1-3 sentences worth re-practicing aloud.',
    '4. NEVER fabricate pronunciation or pitch-accent scores. In pronunciationNoticeZh, explicitly state that text/STT transcript evaluation does not measure pitch accent or pronunciation accuracy.',
    'Return strictly valid JSON matching the SpeakingFeedback schema.',
  ].join('\n');

  const userPrompt = JSON.stringify({
    practiceType: params.practiceType,
    zone: params.zone,
    scenarioTitleZh: params.scenarioTitleZh,
    userGoalZh: params.userGoalZh,
    expectedRegister: params.expectedRegister,
    dialogue: params.turns.map((t) => ({
      speaker: t.speaker,
      textJa: t.textJa,
    })),
    requiredJsonSchema: {
      taskCompleted: 'boolean',
      taskCompletionNoteZh: 'string',
      situationalFitZh: 'string',
      registerAssessmentZh: 'string',
      simplePatternOveruseZh: 'string',
      trueErrors: [
        {
          originalJa: 'string',
          issueZh: 'string',
          correctedJa: 'string',
          grammarPattern: 'optional pattern name in Japanese',
        },
      ],
      unnaturalButValid: [
        {
          originalJa: 'string',
          naturalJa: 'string',
          reasonZh: 'string',
        },
      ],
      validPersonalExpressions: [{ expressionJa: 'string', praiseZh: 'string' }],
      recommendedAlternatives: [
        {
          expressionJa: 'string',
          readingHiragana: 'string',
          meaningZh: 'string',
          usageNoteZh: 'string',
        },
      ],
      sentencesToPractice: [
        {
          sentenceJa: 'string',
          readingHiragana: 'string',
          meaningZh: 'string',
        },
      ],
      detectedWeakGrammarPatterns: ['patternJa strings'],
      pronunciationNoticeZh:
        '說明：本次回饋基於語音辨識文字與語意表現，不包含音高重音或發音評分（語音辨識成功不等於發音正確）。',
    },
  });

  const res = await generateStructuredJson({
    systemPrompt,
    userPrompt,
    schema: SpeakingFeedbackSchema,
    temperature: 0.35,
    maxTokens: 1600,
  });

  if (!res.ok) {
    return res;
  }

  // Persist genuine grammar weaknesses into the personal grammar graph
  for (const err of res.data.trueErrors.slice(0, 3)) {
    if (err.grammarPattern && err.grammarPattern.trim().length > 0) {
      upsertGrammarWeakness({
        patternJa: err.grammarPattern.trim(),
        titleZh: err.issueZh.slice(0, 50),
        category: 'speaking_error',
        explanationZh: err.issueZh,
        naturalExampleJa: err.correctedJa,
        naturalExampleReading: err.correctedJa,
        naturalExampleZh: `改寫自口說原句：「${err.originalJa}」`,
      });
    }
  }

  return {
    ok: true,
    feedback: res.data,
    provider: res.provider,
    model: res.model,
  };
}
