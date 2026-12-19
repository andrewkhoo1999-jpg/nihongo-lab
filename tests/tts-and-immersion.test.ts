import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  pcm16ToWavBuffer,
  sanitizeJapaneseTtsText,
  synthesizeJapaneseSpeech,
} from '@/lib/ai/providers/tts';
import {
  normalizeJapaneseForTts,
  sanitizeChineseLoanwordsInJapanese,
  toAccurateHiragana,
} from '@/lib/japanese/reading';
import { resetDbForTesting } from '@/lib/db';
import {
  extractCandidateExpressionsFromText,
  extractYouTubeVideoId,
  parsePodcastRssXml,
  parseSubtitleOrTranscript,
} from '@/lib/services/immersion-parser';
import { getProviderConfig } from '@/lib/ai/config';

describe('Japanese TTS Guard & Immersion Parser', () => {
  it('blocks Chinese explanations from being mixed into Japanese TTS audio', () => {
    const bad = sanitizeJapaneseTtsText('請聽這段日文對話：いらっしゃいませ');
    expect(bad.ok).toBe(false);

    const good = sanitizeJapaneseTtsText('いらっしゃいませ！カウンターならすぐご案内できますよ。');
    expect(good.ok).toBe(true);
  });

  it('wraps raw 16-bit PCM into a valid RIFF WAVE header for iOS playback', () => {
    const pcm = Buffer.alloc(4800, 0);
    const wav = pcm16ToWavBuffer(pcm, 24000, 1, 16);
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
    expect(wav.length).toBe(44 + pcm.length);
  });

  it('auto-enables Gemini neural TTS when LLM_PROVIDER=gemini and API key is set', () => {
    const prevP = process.env.LLM_PROVIDER;
    const prevK = process.env.LLM_API_KEY;
    const prevT = process.env.TTS_PROVIDER;
    process.env.LLM_PROVIDER = 'gemini';
    process.env.LLM_API_KEY = 'AIza-dummy-key';
    delete process.env.TTS_PROVIDER;
    const cfg = getProviderConfig();
    expect(cfg.tts.provider).toBe('gemini');
    expect(cfg.tts.model).toBe('gemini-3.8-flash-lite-tts');
    expect(cfg.tts.configured).toBe(true);
    process.env.LLM_PROVIDER = prevP;
    process.env.LLM_API_KEY = prevK;
    if (prevT !== undefined) process.env.TTS_PROVIDER = prevT;
  });

  it('extracts YouTube IDs across watch, youtu.be, shorts, and embed links', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=12')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://example.com/not-yt')).toBeNull();
  });

  it('parses public Podcast RSS XML into playable native audio episodes', () => {
    const rss = `<?xml version="1.0"?>
      <rss><channel>
        <title><![CDATA[日常日本語ポッドキャスト]]></title>
        <item>
          <title>EP 12: 東京のカフェ巡り</title>
          <pubDate>Fri, 05 Dec 2026 00:00:00 GMT</pubDate>
          <description>自然な日常会話です。</description>
          <enclosure url="https://example.com/ep12.mp3" type="audio/mpeg" />
        </item>
      </channel></rss>`;
    const parsed = parsePodcastRssXml(rss);
    expect(parsed.channelTitle).toBe('日常日本語ポッドキャスト');
    expect(parsed.episodes).toHaveLength(1);
    expect(parsed.episodes[0].audioUrl).toBe('https://example.com/ep12.mp3');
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

  it('deduplicates concurrent Gemini TTS calls and retries gracefully after transient 429 rate limits', async () => {
    resetDbForTesting(':memory:');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nihongo-tts-test-'));
    const prevProvider = process.env.LLM_PROVIDER;
    const prevKey = process.env.LLM_API_KEY;
    const prevTts = process.env.TTS_PROVIDER;
    const prevCache = process.env.TTS_CACHE_DIR;

    process.env.LLM_PROVIDER = 'gemini';
    process.env.LLM_API_KEY = 'AIza-test-tts';
    process.env.TTS_PROVIDER = 'gemini';
    process.env.TTS_CACHE_DIR = tmpDir;

    let callCount = 0;
    const pcmBase64 = Buffer.alloc(640, 1).toString('base64');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(JSON.stringify({ error: { code: 429, message: 'rate limit' } }), {
          status: 429,
        });
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: pcmBase64 } }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    try {
      // Fire two concurrent identical requests (e.g., look-ahead prefetch + immediate play)
      const [r1, r2] = await Promise.all([
        synthesizeJapaneseSpeech({ textJa: 'おはようございます、今日もよろしくお願いします。', voiceHint: 'female_calm' }),
        synthesizeJapaneseSpeech({ textJa: 'おはようございます、今日もよろしくお願いします。', voiceHint: 'female_calm' }),
      ]);
      expect(r1.ok).toBe(true);
      expect(r2.ok).toBe(true);
      // 1st attempt got 429, 2nd attempt succeeded — concurrent call shared the exact same in-flight promise!
      expect(callCount).toBe(2);
    } finally {
      fetchSpy.mockRestore();
      fs.rmSync(tmpDir, { recursive: true, force: true });
      if (prevProvider !== undefined) process.env.LLM_PROVIDER = prevProvider;
      else delete process.env.LLM_PROVIDER;
      if (prevKey !== undefined) process.env.LLM_API_KEY = prevKey;
      else delete process.env.LLM_API_KEY;
      if (prevTts !== undefined) process.env.TTS_PROVIDER = prevTts;
      else delete process.env.TTS_PROVIDER;
      if (prevCache !== undefined) process.env.TTS_CACHE_DIR = prevCache;
      else delete process.env.TTS_CACHE_DIR;
    }
  });

  it('produces IPADIC-accurate hiragana readings and normalizes Japanese numbers & Chinese loanwords for TTS', async () => {
    const s1 =
      '確認させてください。…はい、大丈夫です。まだ時間があります。ただ、荷物は現在この空港内で見つからない場合、遺失届けの手続きになります。まず、一時的にこちらで預かって、後日ご連絡しますね。';
    const hira1 = await toAccurateHiragana(s1);
    expect(hira1).toContain('にもつは');
    expect(hira1).toContain('いしつとどけのてつづきになります');
    expect(hira1).toContain('こちらであずかって');
    expect(hira1).toContain('ごじつごれんらくしますね');
    expect(hira1).not.toContain('かもつ');
    expect(hira1).not.toContain('いっしょとどけ');

    const s3 = 'あー、静かなとこなら、2ブロック先に「カフェ・ルナ」があります。でも、21時で閉まるので、ご注意を。今からだと、ちょうどいい時間ですよ。';
    const hira3 = await toAccurateHiragana(s3);
    expect(hira3).toContain('いまからだと');

    const tts3 = normalizeJapaneseForTts(s3);
    expect(tts3).toContain('にブロック先に');
    expect(tts3).toContain('にじゅういちじで');
    expect(tts3).not.toContain('2ブロック');

    expect(sanitizeChineseLoanwordsInJapanese('この利口酒はとても美味しいですよ。')).toBe(
      'このリキュールはとても美味しいですよ。'
    );
    expect(normalizeJapaneseForTts('おすすめの利口酒を2杯ください。')).toBe(
      'おすすめのリキュールをにはいください。'
    );
  });
});
