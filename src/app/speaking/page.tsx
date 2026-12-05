'use client';

import React, { useState } from 'react';
import { CURATED_BUNDLES } from '@/lib/curriculum/seed-lessons';
import { SpeakingWorkbench } from '@/components/speaking-workbench';
import { ZONE_METADATA } from '@/lib/types';

export default function SpeakingPage() {
  const [selectedId, setSelectedId] = useState<string>(CURATED_BUNDLES[1].speakingScenario.id);
  const selectedBundle =
    CURATED_BUNDLES.find((b) => b.speakingScenario.id === selectedId) || CURATED_BUNDLES[1];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">AI 口說情境、跟讀與即時反應</h1>
        <p className="text-xs text-sumi-500 mt-1">
          真正麥克風日文語音輸入與日文語音輸出。涵蓋 Guided / Natural / Challenge 三模式、Shadowing 錄音對照、無字即時反應與 30–120 秒自由口說。
        </p>
      </div>

      <div className="grid sm:grid-cols-2 gap-2.5">
        {CURATED_BUNDLES.map((b) => {
          const active = b.speakingScenario.id === selectedBundle.speakingScenario.id;
          return (
            <button
              key={b.speakingScenario.id}
              type="button"
              onClick={() => setSelectedId(b.speakingScenario.id)}
              className={`rounded-2xl border p-3.5 text-left transition ${
                active
                  ? 'border-sage-600 bg-sage-50 dark:bg-sage-700/25'
                  : 'border-washi-300 dark:border-sumi-700 bg-washi-50 dark:bg-sumi-800 hover:border-sage-400'
              }`}
            >
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="font-semibold text-sage-700 dark:text-sage-300">
                  {ZONE_METADATA[b.zone].code} · {b.speakingScenario.register}
                </span>
                <span className="text-sumi-400">{b.speakingScenario.targetTurns} 回合</span>
              </div>
              <div className="text-sm font-medium jp-text line-clamp-1">{b.speakingScenario.titleJa}</div>
              <div className="text-xs text-sumi-500 mt-0.5 line-clamp-1">{b.speakingScenario.titleZh}</div>
            </button>
          );
        })}
      </div>

      <SpeakingWorkbench
        scenario={selectedBundle.speakingScenario}
        zone={selectedBundle.zone}
        shadowingSegments={selectedBundle.listening.segments}
        instantPrompts={selectedBundle.instantPrompts}
        freeSpeakingPrompt={selectedBundle.freeSpeakingPrompt}
      />
    </div>
  );
}
