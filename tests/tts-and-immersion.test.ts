import { describe, expect, it } from 'vitest';
import { sanitizeJapaneseTtsText } from '@/lib/ai/providers/tts';
import {
  extractCandidateExpressionsFromText,
  parseSubtitleOrTranscript,
} from '@/lib/services/immersion-parser';

describe('Japanese TTS Guard & Immersion Parser', () => {
  it('blocks Chinese explanations from being mixed into Japanese TTS audio', () => {
    const bad = sanitizeJapaneseTtsText('請聽這段日文對話：いらっしゃいませ');
    expect(bad.ok).toBe(false);

    const good = sanitizeJapaneseTtsText('いらっしゃいませ！カウンターならすぐご案内できますよ。');
    expect(good.ok).toBe(true);
  });

  it('parses SRT and VTT subtitles with timestamps and speakers', () => {
    const srt = `1
00:00:01,000 --> 00:00:04,500
店員：いらっしゃいませ、お一人ですか？

2
00:00:05,000 --> 00:00:08,200
客：はい、カウンターで大丈夫です。`;

    const segs = parseSubtitleOrTranscript(srt, 'srt');
    expect(segs).toHaveLength(2);
    expect(segs[0].speaker).toBe('店員');
    expect(segs[0].startSec).toBe(1);
    expect(segs[1].textJa).toBe('はい、カウンターで大丈夫です。');
  });

  it('extracts natural Japanese colloquial candidates offline', () => {
    const text = 'さっき売り切れちゃってて、とりあえず別のメニューにしとくよ。ちなみに意外と美味しいんだよね。';
    const cands = extractCandidateExpressionsFromText(text);
    expect(cands.length).toBeGreaterThan(0);
    expect(cands.some((c) => c.includes('とりあえず') || c.includes('ちなみに') || c.includes('とく'))).toBe(true);
  });
});
