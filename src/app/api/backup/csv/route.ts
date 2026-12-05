import { NextRequest, NextResponse } from 'next/server';
import {
  listListeningAttempts,
  listVocabItems,
  todayDateKey,
} from '@/lib/db/repositories';
import { prepareApiRequest } from '@/lib/api-guard';

export const runtime = 'nodejs';

function csvEscape(value: string | number | boolean | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function GET(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  const kind = req.nextUrl.searchParams.get('kind') || 'vocabulary';

  if (kind === 'listening') {
    const attempts = listListeningAttempts(500);
    const header = [
      'date',
      'zone',
      'topic_id',
      'source_type',
      'first_blind_accuracy_pct',
      'first_blind_self_rating_pct',
      'relisten_self_rating_pct',
      'post_transcript_self_rating_pct',
      'retelling_score',
      'duration_seconds',
    ].join(',');
    const lines = attempts.map((a) =>
      [
        a.createdAt,
        a.zone,
        a.topicId,
        a.sourceType,
        a.firstBlindAccuracy,
        a.firstBlindSelfRating,
        a.relistenSelfRating ?? '',
        a.postTranscriptSelfRating ?? '',
        a.retellingScore ?? '',
        a.durationSeconds,
      ]
        .map(csvEscape)
        .join(',')
    );
    const csv = `\uFEFF${header}\n${lines.join('\n')}`;
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="nihongo-lab-listening-${todayDateKey()}.csv"`,
      },
    });
  }

  const vocab = listVocabItems();
  const header = [
    'expression_ja',
    'reading_hiragana',
    'meaning_zh',
    'register',
    'source_type',
    'source_label',
    'reading_score',
    'listening_score',
    'instant_understanding_score',
    'active_speaking_score',
    'is_active_vocab',
    'next_review_at',
    'example_ja',
  ].join(',');

  const lines = vocab.map((v) =>
    [
      v.expressionJa,
      v.readingHiragana,
      v.meaningZh,
      v.register,
      v.sourceType,
      v.sourceLabel,
      v.dimensions.reading.score,
      v.dimensions.listening.score,
      v.dimensions.instantUnderstanding.score,
      v.dimensions.activeSpeaking.score,
      v.isActiveVocab ? 'yes' : 'no',
      v.nextReviewAt,
      v.exampleJa,
    ]
      .map(csvEscape)
      .join(',')
  );

  const csv = `\uFEFF${header}\n${lines.join('\n')}`;
  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="nihongo-lab-vocabulary-${todayDateKey()}.csv"`,
    },
  });
}
