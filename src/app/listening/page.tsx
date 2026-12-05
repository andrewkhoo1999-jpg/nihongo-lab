'use client';

import React, { useState } from 'react';
import { CURATED_BUNDLES } from '@/lib/curriculum/seed-lessons';
import { ListeningWorkbench } from '@/components/listening-workbench';
import { ZONE_METADATA, type Zone } from '@/lib/types';
import { useApp } from '@/components/app-context';

export default function ListeningPage() {
  const { profile } = useApp();
  const [selectedId, setSelectedId] = useState<string>(CURATED_BUNDLES[1].listening.id);

  const selectedBundle =
    CURATED_BUNDLES.find((b) => b.listening.id === selectedId) || CURATED_BUNDLES[1];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">自然聽力訓練（10 步驟盲聽流程）</h1>
        <p className="text-xs text-sumi-500 mt-1">
          依自然日語四級難度區（Zone 1–4）切換練習，嚴格分開記錄首次無字幕、重聽後與看字幕後的理解表現。
        </p>
      </div>

      {/* Zone & Material Picker */}
      <div className="grid sm:grid-cols-2 gap-2.5">
        {CURATED_BUNDLES.map((b) => {
          const active = b.listening.id === selectedBundle.listening.id;
          return (
            <button
              key={b.listening.id}
              type="button"
              onClick={() => setSelectedId(b.listening.id)}
              className={`rounded-2xl border p-3.5 text-left transition ${
                active
                  ? 'border-sage-600 bg-sage-50 dark:bg-sage-700/25'
                  : 'border-washi-300 dark:border-sumi-700 bg-washi-50 dark:bg-sumi-800 hover:border-sage-400'
              }`}
            >
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="font-semibold text-sage-700 dark:text-sage-300">
                  {ZONE_METADATA[b.zone as Zone].code} · {ZONE_METADATA[b.zone as Zone].nameEn}
                </span>
                <span className="text-sumi-400">省略 {b.listening.difficulty.ellipsisLevel}/5</span>
              </div>
              <div className="text-sm font-medium jp-text line-clamp-1">{b.listening.titleJa}</div>
              <div className="text-xs text-sumi-500 mt-0.5 line-clamp-1">{b.listening.titleZh}</div>
            </button>
          );
        })}
      </div>

      <ListeningWorkbench
        material={selectedBundle.listening}
        immersionMode={Boolean(profile?.immersionMode)}
      />
    </div>
  );
}
