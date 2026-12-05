import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prepareApiRequest } from '@/lib/api-guard';
import { parsePodcastRssXml } from '@/lib/services/immersion-parser';

export const runtime = 'nodejs';

const RssFetchSchema = z.object({
  feedUrl: z.string().url(),
});

function isSafePublicHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Fetches a legal, publicly accessible Podcast RSS feed so the learner can listen to
 * genuine native Japanese human podcasts directly inside Immersion Library.
 */
export async function POST(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;

  try {
    const body = await req.json();
    const parsed = RssFetchSchema.safeParse(body);
    if (!parsed.success || !isSafePublicHttpUrl(parsed.data.feedUrl)) {
      return NextResponse.json(
        { ok: false, error: '請提供有效的公開 Podcast RSS 網址（https://...）。' },
        { status: 400 }
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    const res = await fetch(parsed.data.feedUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'NihongoLab-Immersion/1.0 (+public-rss-reader)',
        Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
      },
    });
    clearTimeout(timer);

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: `無法讀取該公開 RSS（HTTP ${res.status}），請確認網址正確且允許公開存取。` },
        { status: 502 }
      );
    }

    const xml = await res.text();
    const { channelTitle, episodes } = parsePodcastRssXml(xml);
    if (episodes.length === 0) {
      return NextResponse.json(
        { ok: false, error: '此 RSS 內找不到可播放的音訊集數（<enclosure>）。' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      ok: true,
      channelTitle,
      episodes,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : '讀取 RSS 失敗' },
      { status: 500 }
    );
  }
}
