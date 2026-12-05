import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  clearLearningHistory,
  getOrCreateProfile,
  updateProfile,
} from '@/lib/db/repositories';
import {
  CorrectionModeSchema,
  DailyDurationSchema,
  SpeakingModeSchema,
  ZoneSchema,
} from '@/lib/types';
import { getCompanionZones } from '@/lib/engine/adaptive';
import { persistToCloudIfConfigured, prepareApiRequest } from '@/lib/api-guard';

export const runtime = 'nodejs';

const PatchProfileSchema = z.object({
  displayName: z.string().min(1).max(40).optional(),
  interfaceLanguage: z.enum(['zh-TW', 'ja']).optional(),
  immersionMode: z.boolean().optional(),
  dailyMinutes: DailyDurationSchema.optional(),
  currentZone: ZoneSchema.optional(),
  dailyNewExpressionsLimit: z.number().int().min(1).max(15).optional(),
  preferredTopics: z.array(z.string()).optional(),
  speakingDefaultMode: SpeakingModeSchema.optional(),
  correctionMode: CorrectionModeSchema.optional(),
  keepRecordings: z.boolean().optional(),
  dailyBudgetUsd: z.number().min(0).max(1000).optional(),
  monthlyBudgetUsd: z.number().min(0).max(5000).optional(),
  themeMode: z.enum(['light', 'dark']).optional(),
});

export async function GET(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  const profile = getOrCreateProfile();
  return NextResponse.json({ ok: true, profile });
}

export async function PATCH(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    const parsed = PatchProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message || '無效的設定資料' },
        { status: 400 }
      );
    }

    const patch: Record<string, unknown> = { ...parsed.data };
    if (parsed.data.currentZone) {
      const companions = getCompanionZones(parsed.data.currentZone);
      patch.reinforcementZone = companions.reinforcementZone;
      patch.challengeZone = companions.challengeZone;
    }
    if (typeof parsed.data.immersionMode === 'boolean') {
      patch.interfaceLanguage = parsed.data.immersionMode ? 'ja' : 'zh-TW';
    }

    const profile = updateProfile(patch);
    await persistToCloudIfConfigured();
    return NextResponse.json({ ok: true, profile });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : '更新失敗' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const denied = await prepareApiRequest(req);
  if (denied) return denied;
  const keepProfile = req.nextUrl.searchParams.get('keepProfile') !== 'false';
  clearLearningHistory(keepProfile);
  const profile = getOrCreateProfile();
  await persistToCloudIfConfigured();
  return NextResponse.json({ ok: true, profile, messageZh: '已清除學習紀錄。' });
}
