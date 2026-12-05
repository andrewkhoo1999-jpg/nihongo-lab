import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  listImmersionItems,
  saveImmersionItem,
} from '@/lib/db/repositories';
import {
  type ImmersionItem,
  ImmersionMediaTypeSchema,
  ZoneSchema,
} from '@/lib/types';
import { parseSubtitleOrTranscript } from '@/lib/services/immersion-parser';
import { persistToCloudIfConfigured, prepareApiRequest } from '@/lib/api-guard';

export const runtime = 'nodejs';

const CreateImmersionSchema = z.object({
  title: z.string().min(1).max(160),
  mediaType: ImmersionMediaTypeSchema,
  sourceUrl: z.string().url().nullable().optional().or(z.literal('')),
  audioUrl: z.string().url().nullable().optional().or(z.literal('')),
  zone: ZoneSchema.default('zone2'),
  rawTranscript: z.string().default(''),
  formatHint: z.enum(['srt', 'vtt', 'txt']).optional(),
  notesZh: z.string().default(''),
  unassistedComprehensionPct: z.number().min(0).max(100).nullable().optional(),
});

export async function GET(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  return NextResponse.json({ ok: true, items: listImmersionItems() });
}

export async function POST(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const parsed = CreateImmersionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message || '媒體教材格式錯誤' },
        { status: 400 }
      );
    }

    const now = new Date().toISOString();
    const segments = parseSubtitleOrTranscript(
      parsed.data.rawTranscript,
      parsed.data.formatHint
    );

    const item: ImmersionItem = {
      id: `imm-${crypto.randomUUID()}`,
      title: parsed.data.title.trim(),
      mediaType: parsed.data.mediaType,
      isRealNativeMedia: true,
      sourceUrl: parsed.data.sourceUrl ? parsed.data.sourceUrl : null,
      audioUrl: parsed.data.audioUrl ? parsed.data.audioUrl : null,
      zone: parsed.data.zone,
      rawTranscript: parsed.data.rawTranscript,
      segments,
      missedSegmentIds: [],
      unassistedComprehensionPct: parsed.data.unassistedComprehensionPct ?? null,
      notesZh: parsed.data.notesZh,
      generatedQuestions: [],
      generatedSpeakingPromptJa: null,
      generatedSpeakingPromptZh: null,
      progressPct: 0,
      createdAt: now,
      updatedAt: now,
    };

    saveImmersionItem(item);
    await persistToCloudIfConfigured();
    return NextResponse.json({ ok: true, item });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : '新增媒體失敗' },
      { status: 500 }
    );
  }
}
