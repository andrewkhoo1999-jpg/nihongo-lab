import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { synthesizeJapaneseSpeech } from '@/lib/ai/providers/tts';

export const runtime = 'nodejs';

const TtsRequestSchema = z.object({
  textJa: z.string().min(1).max(1500),
  voiceHint: z.string().optional(),
  speed: z.number().min(0.7).max(1.4).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = TtsRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: '無效的 TTS 語音請求參數' },
        { status: 400 }
      );
    }

    const result = await synthesizeJapaneseSpeech(parsed.data);
    if (!result.ok) {
      return NextResponse.json(
        {
          ok: false,
          code: result.code,
          fallbackToBrowserTts: result.fallbackToBrowserTts,
          messageZh: result.messageZh,
        },
        { status: result.code === 'invalid_text' ? 400 : 200 }
      );
    }

    return new NextResponse(new Uint8Array(result.audioBuffer), {
      status: 200,
      headers: {
        'Content-Type': result.contentType,
        'X-TTS-Provider': result.provider,
        'X-TTS-Cache-Hit': result.cacheHit ? 'true' : 'false',
        'X-Synthetic-Voice': 'true',
        'X-Voice-Attribution': encodeURIComponent(result.attributionLabelZh),
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        fallbackToBrowserTts: true,
        messageZh: err instanceof Error ? err.message : 'TTS 發生異常',
      },
      { status: 500 }
    );
  }
}
