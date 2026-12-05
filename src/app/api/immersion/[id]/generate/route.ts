import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getImmersionItemById, saveImmersionItem } from '@/lib/db/repositories';
import { ListeningQuestionSchema } from '@/lib/types';
import { generateStructuredJson } from '@/lib/ai/providers/llm';
import { extractCandidateExpressionsFromText } from '@/lib/services/immersion-parser';
import { persistToCloudIfConfigured, prepareApiRequest } from '@/lib/api-guard';

export const runtime = 'nodejs';

const MediaStudyPackSchema = z.object({
  questions: z.array(ListeningQuestionSchema).min(2).max(4),
  speakingPromptJa: z.string().min(1),
  speakingPromptZh: z.string().min(1),
  extractedExpressions: z.array(
    z.object({
      expressionJa: z.string(),
      readingHiragana: z.string(),
      meaningZh: z.string(),
      exampleJa: z.string(),
      contextNoteZh: z.string(),
    })
  ),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  const { id } = await context.params;
  const item = getImmersionItemById(id);
  if (!item) {
    return NextResponse.json({ ok: false, error: '找不到此媒體教材' }, { status: 404 });
  }

  const sampleText = item.segments
    .slice(0, 25)
    .map((s) => `${s.speaker}: ${s.textJa}`)
    .join('\n');

  if (!sampleText.trim()) {
    return NextResponse.json(
      { ok: false, error: '此媒體尚未有逐字稿或字幕內容，請先貼上或匯入字幕檔。' },
      { status: 400 }
    );
  }

  const aiRes = await generateStructuredJson({
    systemPrompt:
      'You are a Japanese immersion tutor. From the provided real native Japanese transcript excerpt, generate 3 comprehension questions (testing gist, reason, nuance), 1 natural speaking prompt, and 3-5 useful spoken chunks with Traditional Chinese explanations. Return strictly valid JSON.',
    userPrompt: JSON.stringify({
      title: item.title,
      zone: item.zone,
      transcriptExcerpt: sampleText.slice(0, 3500),
      schemaHint: {
        questions: [
          {
            id: 'mq-1',
            type: 'gist | detail | reason | condition | intent',
            questionJa: 'string',
            questionZh: 'string',
            answerFormat: 'short_answer',
            expectedPointsZh: ['string'],
            explanationZh: 'string',
          },
        ],
        speakingPromptJa: 'string',
        speakingPromptZh: 'string',
        extractedExpressions: [
          {
            expressionJa: 'string',
            readingHiragana: 'string',
            meaningZh: 'string',
            exampleJa: 'string',
            contextNoteZh: 'string',
          },
        ],
      },
    }),
    schema: MediaStudyPackSchema,
    temperature: 0.4,
    maxTokens: 1500,
  });

  if (!aiRes.ok) {
    // Transparent offline candidate extraction without pretending AI generated it
    const candidates = extractCandidateExpressionsFromText(sampleText);
    return NextResponse.json({
      ok: false,
      code: aiRes.code,
      error: aiRes.messageZh,
      offlineCandidates: candidates,
    });
  }

  const updated = saveImmersionItem({
    ...item,
    generatedQuestions: aiRes.data.questions,
    generatedSpeakingPromptJa: aiRes.data.speakingPromptJa,
    generatedSpeakingPromptZh: aiRes.data.speakingPromptZh,
    updatedAt: new Date().toISOString(),
  });

  await persistToCloudIfConfigured();

  return NextResponse.json({
    ok: true,
    item: updated,
    extractedExpressions: aiRes.data.extractedExpressions,
    provider: aiRes.provider,
    model: aiRes.model,
  });
}
