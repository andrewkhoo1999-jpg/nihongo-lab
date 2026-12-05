import { NextRequest, NextResponse } from 'next/server';
import { transcribeJapaneseAudio } from '@/lib/ai/providers/stt';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get('audio');
    const durationRaw = formData.get('durationSeconds');
    const durationSeconds = durationRaw ? Number(durationRaw) : 15;

    if (!(file instanceof Blob)) {
      return NextResponse.json(
        { ok: false, error: '請提供有效的音訊檔案（欄位名稱：audio）。' },
        { status: 400 }
      );
    }

    const filename = 'name' in file && typeof file.name === 'string' ? file.name : 'speech.webm';
    const result = await transcribeJapaneseAudio({
      audioBlob: file,
      filename,
      durationSeconds: Number.isFinite(durationSeconds) ? durationSeconds : 15,
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          ok: false,
          code: result.code,
          fallbackToBrowserStt: result.fallbackToBrowserStt,
          messageZh: result.messageZh,
        },
        { status: 200 }
      );
    }

    return NextResponse.json({
      ok: true,
      transcriptJa: result.transcriptJa,
      provider: result.provider,
      model: result.model,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        fallbackToBrowserStt: true,
        messageZh: err instanceof Error ? err.message : '語音辨識發生異常',
      },
      { status: 500 }
    );
  }
}
