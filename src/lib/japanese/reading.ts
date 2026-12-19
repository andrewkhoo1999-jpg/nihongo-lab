import { execFile } from 'node:child_process';
import path from 'node:path';
import type { IpadicFeatures, Tokenizer } from 'kuromoji';
import type { DailyLessonContent } from '@/lib/types';

let mecabAvailable: boolean | null = null;
let tokenizerPromise: Promise<Tokenizer<IpadicFeatures>> | null = null;

function runMecabReading(text: string): Promise<string | null> {
  if (mecabAvailable === false) return Promise.resolve(null);
  return new Promise((resolve) => {
    const child = execFile(
      'mecab',
      ['--node-format=%M\\t%f[7]\\n', '--unk-format=%M\\t*\\n', '--eos-format='],
      { timeout: 5_000, maxBuffer: 2 * 1024 * 1024 },
      (err, stdout) => {
        if (err) {
          if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
            mecabAvailable = false;
          }
          resolve(null);
          return;
        }
        mecabAvailable = true;
        const lines = stdout.split(/\r?\n/);
        const parts: string[] = [];
        for (const line of lines) {
          if (!line) continue;
          const tabIdx = line.indexOf('\t');
          if (tabIdx === -1) {
            parts.push(line);
            continue;
          }
          const surface = line.slice(0, tabIdx);
          const reading = line.slice(tabIdx + 1).trim();
          if (!KANJI_RE.test(surface) || !reading || reading === '*') {
            parts.push(surface);
          } else {
            // Preserve any leading whitespace captured by %M
            const leadWs = surface.match(/^\s+/)?.[0] || '';
            parts.push(leadWs + katakanaToHiragana(reading));
          }
        }
        resolve(parts.join(''));
      }
    );
    child.stdin?.end(`${text}\n`);
  });
}

async function getTokenizer(): Promise<Tokenizer<IpadicFeatures>> {
  if (!tokenizerPromise) {
    const kuromojiMod = await import('kuromoji');
    const kuromoji = kuromojiMod.default || kuromojiMod;
    const dicPath = path.join(process.cwd(), 'node_modules', 'kuromoji', 'dict');
    tokenizerPromise = new Promise((resolve, reject) => {
      kuromoji.builder({ dicPath }).build((err, tokenizer) => {
        if (err || !tokenizer) {
          tokenizerPromise = null;
          reject(err || new Error('Failed to initialize kuromoji tokenizer'));
          return;
        }
        resolve(tokenizer);
      });
    });
  }
  return tokenizerPromise;
}

const KANJI_RE = /[\u4E00-\u9FFF\u3400-\u4DBF々]/;

function katakanaToHiragana(str: string): string {
  return str.replace(/[\u30A1-\u30F6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60)
  );
}

/**
 * Replaces Chinese-only words / loanword translations that LLMs occasionally slip into
 * Japanese dialogue (e.g. 利口酒 -> リキュール) with authentic natural Japanese.
 */
const CHINESE_LOANWORD_FIXES: Array<[RegExp, string]> = [
  [/利口酒/g, 'リキュール'],
  [/雞尾酒|鸡尾酒/g, 'カクテル'],
  [/威士忌/g, 'ウイスキー'],
  [/白蘭地|白兰地/g, 'ブランデー'],
  [/起司|起士|芝士/g, 'チーズ'],
  [/優格|酸奶/g, 'ヨーグルト'],
  [/三明治/g, 'サンドイッチ'],
  [/義大利麵|意大利面/g, 'パスタ'],
  [/冰淇淋/g, 'アイスクリーム'],
  [/巧克力/g, 'チョコレート'],
  [/菜單|菜单/g, 'メニュー'],
  [/計程車|出租車|出租车/g, 'タクシー'],
  [/公車|公交車|公交车/g, 'バス'],
  [/地鐵|地铁|捷運/g, '地下鉄'],
  [/超商|便利店/g, 'コンビニ'],
  [/行動電源|充電寶|充电宝/g, 'モバイルバッテリー'],
  [/結帳|結賬|结账/g, 'お会計'],
];

export function sanitizeChineseLoanwordsInJapanese(textJa: string): string {
  if (!textJa) return textJa;
  let out = textJa;
  for (const [pattern, replacement] of CHINESE_LOANWORD_FIXES) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

/**
 * High-frequency spoken-Japanese compounds that IPADIC's longest-match tokenizer can mis-segment
 * (e.g. 十分間に合います -> 十分間 + に + 合います instead of じゅうぶん + まにあいます).
 */
const COMPOUND_READING_FIXES: Array<[RegExp, string]> = [
  [/十分間に合/g, 'じゅうぶんまにあ'],
  [/間に合/g, 'まにあ'],
  [/遺失届け/g, 'いしつとどけ'],
  [/遺失届/g, 'いしつとどけ'],
];

function applyCompoundReadingPreFixes(textJa: string): string {
  let out = textJa;
  for (const [pattern, replacement] of COMPOUND_READING_FIXES) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

/**
 * Deterministically converts Kanji in Japanese text to accurate Hiragana readings
 * using MeCab/kuromoji (IPADIC morphological analyzer), eliminating LLM furigana hallucinations
 * such as 荷物->かもつ, 遺失->いっしょ, or ご連絡->ごじつれん.
 * Non-kanji tokens (particles は/へ/を, hiragana, katakana, punctuation) stay exact.
 */
export async function toAccurateHiragana(textJa: string): Promise<string> {
  const cleaned = applyCompoundReadingPreFixes(
    sanitizeChineseLoanwordsInJapanese(textJa || '').trim()
  );
  if (!cleaned) return '';
  if (!KANJI_RE.test(cleaned)) return cleaned;

  // Prefer native MeCab C++ CLI on Linux/Render (0 MB persistent RAM, ~10ms, IPADIC exact)
  const mecabOut = await runMecabReading(cleaned);
  if (mecabOut) {
    return mecabOut;
  }

  // Fallback to lazy kuromoji (Windows dev / local Vitest)
  try {
    const tokenizer = await getTokenizer();
    const tokens = tokenizer.tokenize(cleaned);
    return tokens
      .map((t) => {
        if (!KANJI_RE.test(t.surface_form)) {
          return t.surface_form;
        }
        if (t.reading && t.reading !== '*') {
          return katakanaToHiragana(t.reading);
        }
        return t.surface_form;
      })
      .join('');
  } catch {
    return cleaned;
  }
}

function intToJapaneseReading(n: number): string {
  if (!Number.isFinite(n) || n < 0) return String(n);
  if (n === 0) return 'ぜろ';
  if (n > 99999) return String(n);

  const digits = ['', 'いち', 'に', 'さん', 'よん', 'ご', 'ろく', 'なな', 'はち', 'きゅう'];
  let rem = Math.floor(n);
  let out = '';

  const man = Math.floor(rem / 10000);
  if (man > 0) {
    out += `${digits[man]}まん`;
    rem %= 10000;
  }

  const sen = Math.floor(rem / 1000);
  if (sen > 0) {
    if (sen === 1) out += 'せん';
    else if (sen === 3) out += 'さんぜん';
    else if (sen === 8) out += 'はっせん';
    else out += `${digits[sen]}せん`;
    rem %= 1000;
  }

  const hyaku = Math.floor(rem / 100);
  if (hyaku > 0) {
    if (hyaku === 1) out += 'ひゃく';
    else if (hyaku === 3) out += 'さんびゃく';
    else if (hyaku === 6) out += 'ろっぴゃく';
    else if (hyaku === 8) out += 'はっぴゃく';
    else out += `${digits[hyaku]}ひゃく`;
    rem %= 100;
  }

  const juu = Math.floor(rem / 10);
  if (juu > 0) {
    out += juu === 1 ? 'じゅう' : `${digits[juu]}じゅう`;
    rem %= 10;
  }

  if (rem > 0) {
    out += digits[rem];
  }

  return out;
}

function readHoursJa(n: number): string {
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  const prefix = tens === 0 ? '' : tens === 1 ? 'じゅう' : `${intToJapaneseReading(tens)}じゅう`;
  if (ones === 0) return `${prefix}じ`;
  if (ones === 4) return `${prefix}よじ`;
  if (ones === 7) return `${prefix}しちじ`;
  if (ones === 9) return `${prefix}くじ`;
  return `${intToJapaneseReading(n)}じ`;
}

function readMinutesJa(n: number): string {
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  const prefix = tens === 0 ? '' : tens === 1 ? 'じゅう' : `${intToJapaneseReading(tens)}じゅう`;
  if (ones === 0) {
    if (n === 0) return 'ぜろふん';
    if (n === 10) return 'じゅっぷん';
    return `${intToJapaneseReading(tens)}じゅっぷん`;
  }
  if (ones === 1) return `${prefix}いっぷん`;
  if (ones === 3) return `${prefix}さんぷん`;
  if (ones === 4) return `${prefix}よんぷん`;
  if (ones === 6) return `${prefix}ろっぷん`;
  if (ones === 8) return `${prefix}はっぷん`;
  return `${intToJapaneseReading(n)}ふん`;
}

function readCounterWithSokuon(
  n: number,
  unit: string,
  overrides: Record<number, string>
): string {
  if (overrides[n]) return overrides[n];
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  if (tens > 0 && overrides[ones]) {
    const prefix = tens === 1 ? 'じゅう' : `${intToJapaneseReading(tens)}じゅう`;
    return `${prefix}${overrides[ones]}`;
  }
  return `${intToJapaneseReading(n)}${unit}`;
}

/**
 * Prepares Japanese text for multilingual neural TTS (Gemini TTS) so ASCII digits next to
 * katakana or counters (e.g. "2ブロック先に", "21時", "3番線") are NEVER misread as English
 * ("two-burokku") and Chinese loanwords ("利口酒") are converted to natural Japanese ("リキュール").
 * Note: Used ONLY for TTS synthesis input; on-screen display keeps natural Japanese orthography.
 */
export function normalizeJapaneseForTts(textJa: string): string {
  let out = sanitizeChineseLoanwordsInJapanese(textJa || '').trim();
  if (!out) return '';

  // Normalize full-width digits to ASCII digits and strip commas inside numbers (e.g. 1,500円 -> 1500円)
  out = out.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
  out = out.replace(/(\d),(\d{3})\b/g, '$1$2');

  // Time: HH時MM分 / HH時半 / HH時 / HH時間
  out = out.replace(/(\d{1,2})時半/g, (_, h) => `${readHoursJa(Number(h))}はん`);
  out = out.replace(/(\d{1,2})時間/g, (_, h) => {
    const n = Number(h);
    if (n === 4) return 'よじかん';
    if (n === 9) return 'くじかん';
    return `${intToJapaneseReading(n)}じかん`;
  });
  out = out.replace(/(\d{1,2})時/g, (_, h) => readHoursJa(Number(h)));
  out = out.replace(/(\d{1,2})分/g, (_, m) => readMinutesJa(Number(m)));
  out = out.replace(/(\d{1,3})秒/g, (_, s) => `${intToJapaneseReading(Number(s))}びょう`);

  // People & native counters
  out = out.replace(/(\d{1,2})人/g, (_, d) => {
    const n = Number(d);
    if (n === 1) return 'ひとり';
    if (n === 2) return 'ふたり';
    if (n === 4) return 'よにん';
    return `${intToJapaneseReading(n)}にん`;
  });
  out = out.replace(/(\d)つ/g, (_, d) => {
    const nativeMap: Record<number, string> = {
      1: 'ひとつ',
      2: 'ふたつ',
      3: 'みっつ',
      4: 'よっつ',
      5: 'いつつ',
      6: 'むっつ',
      7: 'ななつ',
      8: 'やっつ',
      9: 'ここのつ',
    };
    return nativeMap[Number(d)] || `${intToJapaneseReading(Number(d))}つ`;
  });

  // Common Japanese counters (floors, platforms, yen, items, cups, times, etc.)
  out = out.replace(/(\d{1,5})円/g, (_, d) => `${intToJapaneseReading(Number(d))}えん`);
  out = out.replace(/(\d{1,2})番線/g, (_, d) => `${intToJapaneseReading(Number(d))}ばんせん`);
  out = out.replace(/(\d{1,3})番/g, (_, d) => `${intToJapaneseReading(Number(d))}ばん`);
  out = out.replace(/(\d{1,2})階/g, (_, d) =>
    readCounterWithSokuon(Number(d), 'かい', {
      1: 'いっかい',
      3: 'さんがい',
      6: 'ろっかい',
      8: 'はっかい',
      10: 'じゅっかい',
    })
  );
  out = out.replace(/(\d{1,2})個/g, (_, d) =>
    readCounterWithSokuon(Number(d), 'こ', {
      1: 'いっこ',
      6: 'ろっこ',
      8: 'はっこ',
      10: 'じゅっこ',
    })
  );
  out = out.replace(/(\d{1,2})回/g, (_, d) =>
    readCounterWithSokuon(Number(d), 'かい', {
      1: 'いっかい',
      6: 'ろっかい',
      8: 'はっかい',
      10: 'じゅっかい',
    })
  );
  out = out.replace(/(\d{1,2})杯/g, (_, d) =>
    readCounterWithSokuon(Number(d), 'はい', {
      1: 'いっぱい',
      3: 'さんばい',
      6: 'ろっぱい',
      8: 'はっぱい',
      10: 'じゅっぱい',
    })
  );
  out = out.replace(/(\d{1,2})本/g, (_, d) =>
    readCounterWithSokuon(Number(d), 'ほん', {
      1: 'いっぽん',
      3: 'さんぼん',
      6: 'ろっぽん',
      8: 'はっぽん',
      10: 'じゅっぽん',
    })
  );
  out = out.replace(/(\d{1,3})名/g, (_, d) => `${intToJapaneseReading(Number(d))}めい`);
  out = out.replace(/(\d{1,3})枚/g, (_, d) => `${intToJapaneseReading(Number(d))}まい`);
  out = out.replace(/(\d{1,3})台/g, (_, d) => `${intToJapaneseReading(Number(d))}だい`);

  // CRITICAL: Digits directly before Katakana (e.g. "2ブロック", "3キロ", "500メートル", "2カップ")
  // Always convert to Japanese reading so multilingual Gemini TTS NEVER reads "2" as English "two"!
  out = out.replace(/(\d{1,5})(?=[\u30A0-\u30FF])/g, (_, d) => intToJapaneseReading(Number(d)));

  return out;
}

/**
 * Sanitizes Chinese loanwords and recomputes deterministic, 100% IPADIC-accurate hiragana
 * readings across every segment, expression, grammar note, instant prompt, and speaking scenario.
 */
export async function enrichLessonReadings(
  content: DailyLessonContent
): Promise<DailyLessonContent> {
  const segments = await Promise.all(
    content.listening.segments.map(async (seg) => {
      const textJa = sanitizeChineseLoanwordsInJapanese(seg.textJa);
      return {
        ...seg,
        textJa,
        furiganaJa: await toAccurateHiragana(textJa),
      };
    })
  );

  const keyExpressions = await Promise.all(
    content.listening.keyExpressions.map(async (exp) => {
      const expressionJa = sanitizeChineseLoanwordsInJapanese(exp.expressionJa);
      const exampleJa = sanitizeChineseLoanwordsInJapanese(exp.exampleJa);
      return {
        ...exp,
        expressionJa,
        readingHiragana: await toAccurateHiragana(expressionJa),
        exampleJa,
        exampleReading: await toAccurateHiragana(exampleJa),
      };
    })
  );

  const grammarNotes = await Promise.all(
    content.listening.grammarNotes.map(async (note) => {
      const exampleJa = sanitizeChineseLoanwordsInJapanese(note.exampleJa);
      return {
        ...note,
        exampleJa,
        exampleReading: await toAccurateHiragana(exampleJa),
      };
    })
  );

  const instantPrompts = await Promise.all(
    content.instantPrompts.map(async (ip) => {
      const promptJa = sanitizeChineseLoanwordsInJapanese(ip.promptJa);
      return {
        ...ip,
        promptJa,
        promptFurigana: await toAccurateHiragana(promptJa),
        sampleNaturalRepliesJa: ip.sampleNaturalRepliesJa.map(sanitizeChineseLoanwordsInJapanese),
      };
    })
  );

  const openingLineJa = sanitizeChineseLoanwordsInJapanese(content.speakingScenario.openingLineJa);
  const openingLineFurigana = await toAccurateHiragana(openingLineJa);

  return {
    ...content,
    listening: {
      ...content.listening,
      titleJa: sanitizeChineseLoanwordsInJapanese(content.listening.titleJa),
      segments,
      keyExpressions,
      grammarNotes,
    },
    instantPrompts,
    speakingScenario: {
      ...content.speakingScenario,
      titleJa: sanitizeChineseLoanwordsInJapanese(content.speakingScenario.titleJa),
      openingLineJa,
      openingLineFurigana,
    },
  };
}
