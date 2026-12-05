import type { TranscriptSegment } from '@/lib/types';

function parseTimestampToSeconds(ts: string): number {
  const cleaned = ts.trim().replace(',', '.');
  const parts = cleaned.split(':').map(Number);
  if (parts.length === 3 && parts.every((n) => !Number.isNaN(n))) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2 && parts.every((n) => !Number.isNaN(n))) {
    return parts[0] * 60 + parts[1];
  }
  return 0;
}

/**
 * Parses SRT, VTT, or plain Japanese transcript text into clean sentence segments.
 * Strictly handles user-provided legal files/text without scraping or bypassing DRM.
 */
export function parseSubtitleOrTranscript(
  rawContent: string,
  formatHint?: 'srt' | 'vtt' | 'txt'
): TranscriptSegment[] {
  const normalized = rawContent.replace(/\r\n/g, '\n').replace(/^\uFEFF/, '').trim();
  if (!normalized) return [];

  const isVtt = formatHint === 'vtt' || normalized.startsWith('WEBVTT');
  const isSrt =
    formatHint === 'srt' ||
    /\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,.]\d{3}/.test(normalized);

  if (isVtt || isSrt) {
    const blocks = normalized
      .replace(/^WEBVTT[^\n]*\n+/, '')
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean);

    const segments: TranscriptSegment[] = [];
    for (const block of blocks) {
      const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
      const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
      if (timeLineIdx === -1) continue;
      const [startRaw, endRaw] = lines[timeLineIdx].split('-->').map((s) => s.trim().split(' ')[0]);
      const textLines = lines
        .slice(timeLineIdx + 1)
        .join(' ')
        .replace(/<[^>]+>/g, '')
        .trim();
      if (!textLines) continue;

      let speaker = '話者';
      let textJa = textLines;
      const speakerMatch = textLines.match(/^([^：:「」]{1,12})[：:]\s*(.+)$/);
      if (speakerMatch) {
        speaker = speakerMatch[1].trim();
        textJa = speakerMatch[2].trim();
      }

      segments.push({
        id: `imm-seg-${segments.length + 1}`,
        speaker,
        textJa,
        furiganaJa: textJa,
        translationZh: '（請先無字幕理解，可按需使用 AI 解析或自行筆記）',
        startSec: parseTimestampToSeconds(startRaw),
        endSec: parseTimestampToSeconds(endRaw),
      });
    }
    if (segments.length > 0) return segments;
  }

  // Plain text fallback: split by line breaks or Japanese sentence endings
  const rawLines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  for (const line of rawLines) {
    if (line.length <= 70) {
      chunks.push(line);
    } else {
      const split = line.match(/[^。！？]+[。！？]?/g) || [line];
      chunks.push(...split.map((s) => s.trim()).filter(Boolean));
    }
  }

  return chunks.map((chunk, idx) => {
    let speaker = '話者';
    let textJa = chunk;
    const speakerMatch = chunk.match(/^([^：:「」]{1,12})[：:]\s*(.+)$/);
    if (speakerMatch) {
      speaker = speakerMatch[1].trim();
      textJa = speakerMatch[2].trim();
    }
    return {
      id: `imm-seg-${idx + 1}`,
      speaker,
      textJa,
      furiganaJa: textJa,
      translationZh: '（尚未附中文翻譯；可先盲聽或點擊生成解析）',
    };
  });
}

/**
 * Heuristic extraction of notable Japanese expressions/chunks from real transcripts
 * so users can still extract useful phrases offline without an LLM API key.
 */
export function extractCandidateExpressionsFromText(textJa: string): string[] {
  const candidates = new Set<string>();
  const patterns = [
    /[ぁ-んァ-ヶ一-龥]{2,8}(?:ちゃう|じゃう|とく|てみる|てくる|ておく|っぽい|みたい|わけ|はず|ながら|ものの|どころか)/g,
    /(?:ちなみに|やっぱり|なんだか|とりあえず|せっかく|さすがに|もともと|意外と|というか|ぶっちゃけ|なるほど|たしかに|もしかして)/g,
  ];
  for (const p of patterns) {
    const matches = textJa.match(p) || [];
    for (const m of matches) {
      candidates.add(m);
    }
  }
  return Array.from(candidates).slice(0, 12);
}

/**
 * Extracts a YouTube video ID from standard watch, youtu.be, shorts, or embed URLs.
 */
export function extractYouTubeVideoId(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  const patterns = [
    /(?:youtube\.com\/watch\?[^#\s]*v=)([A-Za-z0-9_-]{11})/,
    /(?:youtu\.be\/)([A-Za-z0-9_-]{11})/,
    /(?:youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/,
    /(?:youtube\.com\/embed\/)([A-Za-z0-9_-]{11})/,
  ];
  for (const p of patterns) {
    const m = trimmed.match(p);
    if (m && m[1]) return m[1];
  }
  return null;
}

export interface PodcastRssEpisode {
  title: string;
  audioUrl: string;
  pubDate: string;
  description: string;
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parses a legal public Podcast RSS XML feed into playable audio episodes.
 */
export function parsePodcastRssXml(xml: string): {
  channelTitle: string;
  episodes: PodcastRssEpisode[];
} {
  const channelTitleMatch = xml.match(/<channel>[\s\S]*?<title>([\s\S]*?)<\/title>/i);
  const channelTitle = channelTitleMatch ? decodeXmlEntities(channelTitleMatch[1]) : 'Japanese Podcast';

  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  const episodes: PodcastRssEpisode[] = [];

  for (const itemXml of itemMatches) {
    const encMatch = itemXml.match(/<enclosure[^>]*\burl=["']([^"']+)["'][^>]*>/i);
    if (!encMatch || !encMatch[1]) continue;
    const audioUrl = encMatch[1].replace(/&amp;/g, '&').trim();
    if (!audioUrl.startsWith('http://') && !audioUrl.startsWith('https://')) continue;

    const titleMatch = itemXml.match(/<title>([\s\S]*?)<\/title>/i);
    const pubDateMatch = itemXml.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
    const descMatch = itemXml.match(/<description>([\s\S]*?)<\/description>/i);

    episodes.push({
      title: titleMatch ? decodeXmlEntities(titleMatch[1]) : `Episode ${episodes.length + 1}`,
      audioUrl,
      pubDate: pubDateMatch ? decodeXmlEntities(pubDateMatch[1]) : '',
      description: descMatch ? decodeXmlEntities(descMatch[1]).slice(0, 260) : '',
    });

    if (episodes.length >= 15) break;
  }

  return { channelTitle, episodes };
}

