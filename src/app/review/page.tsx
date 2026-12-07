'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Mic,
  Plus,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { GrammarWeakness, VocabDimensionKey, VocabItem } from '@/lib/types';
import type { ReviewModality, ReviewQuality } from '@/lib/engine/srs';
import {
  playJapaneseSpeech,
  startBrowserJapaneseRecognition,
  stopJapaneseSpeech,
  type BrowserRecognitionHandle,
} from '@/lib/speech/client-speech';

interface EnrichedVocab extends VocabItem {
  isDue: boolean;
  recommendedTask: {
    dimension: VocabDimensionKey;
    modality: ReviewModality;
    reasonZh: string;
  };
}

const DIM_LABELS: Record<VocabDimensionKey, string> = {
  reading: '閱讀辨識',
  listening: '聽覺辨識',
  instantUnderstanding: '即時語意理解',
  activeSpeaking: '主動口說使用',
};

const MODALITY_LABELS: Record<ReviewModality, string> = {
  listening_meaning: '聽音辨義（先純聽不看字）',
  contextual_cloze: '情境填空（Contextual Cloze）',
  unprompted_spoken: '無提示口頭回答',
  sentence_creation: '自己造自然日文句',
  cross_context_reuse: '在新情境中主動使用',
  flashcard: '語氣與閱讀確認',
};

export default function ReviewPage() {
  const [tab, setTab] = useState<'vocab' | 'grammar'>('vocab');
  const [vocabItems, setVocabItems] = useState<EnrichedVocab[]>([]);
  const [dueCount, setDueCount] = useState(0);
  const [intakeReason, setIntakeReason] = useState('');
  const [grammarItems, setGrammarItems] = useState<GrammarWeakness[]>([]);

  // Active review card state
  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [userOutputJa, setUserOutputJa] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const recRef = useRef<BrowserRecognitionHandle | null>(null);

  // Add vocab form
  const [showAddVocab, setShowAddVocab] = useState(false);
  const [newExp, setNewExp] = useState({
    expressionJa: '',
    readingHiragana: '',
    meaningZh: '',
    exampleJa: '',
    contextNoteZh: '',
  });

  const loadAll = async (justReviewedId?: string) => {
    const [vRes, gRes] = await Promise.all([
      fetch('/api/vocabulary', { cache: 'no-store' }).then((r) => r.json()),
      fetch('/api/grammar', { cache: 'no-store' }).then((r) => r.json()),
    ]);
    if (vRes.ok) {
      const list: EnrichedVocab[] = vRes.items || [];
      setVocabItems(list);
      setDueCount(vRes.dueCount || 0);
      setIntakeReason(vRes.intakePolicy?.reasonZh || '');

      // Pick the next DUE card that is NOT the card we just reviewed!
      // When all due cards are finished, set activeCardId = null to show a clean completion state
      // instead of recycling the same word back-to-back.
      const dueCards = list.filter((i) => i.isDue && i.id !== justReviewedId);
      setActiveCardId(dueCards[0]?.id || null);
    }
    if (gRes.ok) {
      setGrammarItems(gRes.items || []);
    }
  };

  useEffect(() => {
    loadAll();
    return () => recRef.current?.stop();
  }, []);

  const activeCard = vocabItems.find((v) => v.id === activeCardId) || null;

  const handleReviewSubmit = async (quality: ReviewQuality) => {
    if (!activeCard) return;
    const res = await fetch(`/api/vocabulary/${activeCard.id}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dimension: activeCard.recommendedTask.dimension,
        quality,
        contextTag: activeCard.recommendedTask.modality,
      }),
    });
    if (res.ok) {
      const finishedId = activeCard.id;
      setRevealed(false);
      setUserOutputJa('');
      await loadAll(finishedId);
    }
  };

  const handleAddVocab = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newExp.expressionJa.trim() || !newExp.meaningZh.trim()) return;
    const res = await fetch('/api/vocabulary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expressionJa: newExp.expressionJa,
        readingHiragana: newExp.readingHiragana || newExp.expressionJa,
        meaningZh: newExp.meaningZh,
        exampleJa: newExp.exampleJa || newExp.expressionJa,
        exampleReading: newExp.readingHiragana || newExp.expressionJa,
        exampleZh: newExp.meaningZh,
        contextNoteZh: newExp.contextNoteZh || '手動加入高頻自然表達',
        register: 'neutral',
        sourceType: 'manual',
        sourceLabel: '手動新增',
      }),
    });
    if (res.ok) {
      setNewExp({ expressionJa: '', readingHiragana: '', meaningZh: '', exampleJa: '', contextNoteZh: '' });
      setShowAddVocab(false);
      await loadAll();
    }
  };

  const handleGrammarPractice = async (id: string, succeeded: boolean) => {
    await fetch('/api/grammar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'practice',
        id,
        succeeded,
        contextTag: `grammar_drill_${new Date().toISOString().slice(0, 10)}`,
      }),
    });
    await loadAll();
  };

  const toggleMic = async () => {
    setMicError(null);
    if (isRecording) {
      recRef.current?.stop();
      recRef.current = null;
      setIsRecording(false);
      return;
    }
    // Stop any playing audio first and wait 120ms so iOS AVAudioSession releases playback cleanly
    stopJapaneseSpeech();
    await new Promise((r) => setTimeout(r, 120));

    const h = startBrowserJapaneseRecognition({
      onTranscript: (text) => setUserOutputJa(text),
      onError: (msg) => {
        setMicError(msg);
        setIsRecording(false);
      },
      onEnd: () => setIsRecording(false),
    });
    if (h) {
      recRef.current = h;
      setIsRecording(true);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">四維度詞彙複習與個人文法弱點</h1>
          <p className="text-xs text-sumi-500 mt-1">
            閱讀認得不等於聽得懂或說得出；系統針對「閱讀、聽覺、即時理解、主動口說」四個維度分開排程。
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab('vocab')}
            className={tab === 'vocab' ? 'btn-primary text-xs' : 'btn-secondary text-xs'}
          >
            詞彙與 Chunk（到期 {dueCount}）
          </button>
          <button
            type="button"
            onClick={() => setTab('grammar')}
            className={tab === 'grammar' ? 'btn-primary text-xs' : 'btn-secondary text-xs'}
          >
            文法弱點圖譜（{grammarItems.filter((g) => g.status !== 'mastered').length}）
          </button>
        </div>
      </div>

      {/* ==================== VOCABULARY 4D SRS ==================== */}
      {tab === 'vocab' && (
        <div className="space-y-5">
          <div className="rounded-xl bg-sage-50 dark:bg-sage-700/15 border border-sage-300/60 px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2">
            <span>{intakeReason || '預設每日新增 3–5 個高頻自然表達，避免複習積壓。'}</span>
            <button
              type="button"
              onClick={() => setShowAddVocab((v) => !v)}
              className="btn-secondary text-xs py-1"
            >
              <Plus className="w-3.5 h-3.5" /> 手動新增表達
            </button>
          </div>

          {showAddVocab && (
            <form onSubmit={handleAddVocab} className="card-surface p-4 space-y-3">
              <div className="grid sm:grid-cols-3 gap-2.5">
                <input
                  required
                  placeholder="日文自然表達（例：助かります）"
                  value={newExp.expressionJa}
                  onChange={(e) => setNewExp((p) => ({ ...p, expressionJa: e.target.value }))}
                  className="input-field jp-text"
                />
                <input
                  placeholder="平假名讀音（例：たすかります）"
                  value={newExp.readingHiragana}
                  onChange={(e) => setNewExp((p) => ({ ...p, readingHiragana: e.target.value }))}
                  className="input-field jp-text"
                />
                <input
                  required
                  placeholder="繁體中文意思"
                  value={newExp.meaningZh}
                  onChange={(e) => setNewExp((p) => ({ ...p, meaningZh: e.target.value }))}
                  className="input-field"
                />
              </div>
              <div className="grid sm:grid-cols-2 gap-2.5">
                <input
                  placeholder="自然日文例句（選填）"
                  value={newExp.exampleJa}
                  onChange={(e) => setNewExp((p) => ({ ...p, exampleJa: e.target.value }))}
                  className="input-field jp-text"
                />
                <input
                  placeholder="使用情境與語氣筆記（選填）"
                  value={newExp.contextNoteZh}
                  onChange={(e) => setNewExp((p) => ({ ...p, contextNoteZh: e.target.value }))}
                  className="input-field"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowAddVocab(false)} className="btn-secondary text-xs">
                  取消
                </button>
                <button type="submit" className="btn-primary text-xs">
                  儲存並排入四維度 SRS
                </button>
              </div>
            </form>
          )}

          {/* Active Multi-modal Review Card */}
          {activeCard ? (
            <div className="card-surface p-6 space-y-4 border-sage-400/70">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="px-2.5 py-1 rounded-full bg-sage-100 dark:bg-sage-700/40 text-sage-700 dark:text-sage-200 font-medium">
                  目標維度：{DIM_LABELS[activeCard.recommendedTask.dimension]}
                </span>
                <span className="text-sumi-500">
                  題型：{MODALITY_LABELS[activeCard.recommendedTask.modality]}
                </span>
              </div>

              <p className="text-xs text-sumi-500">{activeCard.recommendedTask.reasonZh}</p>

              {/* Prompt tailored to modality */}
              <div className="rounded-2xl bg-washi-100 dark:bg-sumi-900/60 p-5 space-y-3">
                {activeCard.recommendedTask.modality === 'listening_meaning' && !revealed ? (
                  <div className="space-y-3 text-center">
                    <p className="text-sm font-medium">不看文字，先聽聲音辨識此自然表達與例句意思</p>
                    <button
                      type="button"
                      onClick={() =>
                        playJapaneseSpeech({
                          textJa: activeCard.exampleJa || activeCard.expressionJa,
                        })
                      }
                      className="btn-primary"
                    >
                      <Volume2 className="w-4 h-4" /> 播放日文語音
                    </button>
                  </div>
                ) : activeCard.recommendedTask.dimension === 'activeSpeaking' ? (
                  <div className="space-y-3">
                    <div className="text-xs text-sumi-500">
                      請在不看答案的情況下，用以下中文意思／情境直接說出一個包含該自然表達的日文句子：
                    </div>
                    <div className="text-base font-semibold">{activeCard.meaningZh}</div>
                    <div className="text-xs text-sumi-500">情境提示：{activeCard.contextNoteZh}</div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={toggleMic}
                        className={isRecording ? 'btn-primary bg-clay-500 hover:bg-clay-500 text-xs' : 'btn-secondary text-xs'}
                      >
                        {isRecording ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                        <span>{isRecording ? '停止收音' : '用麥克風即時口頭造句'}</span>
                      </button>
                      {isRecording && (
                        <span className="text-xs text-clay-500 font-medium animate-pulse">
                          正在即時聽取日文，請直接說話…
                        </span>
                      )}
                    </div>
                    {micError && (
                      <p className="text-xs text-clay-500">{micError}</p>
                    )}
                    <textarea
                      rows={2}
                      value={userOutputJa}
                      onChange={(e) => setUserOutputJa(e.target.value)}
                      placeholder="邊講會即時出字（也可直接點這裡用 iPhone 日文鍵盤麥克風聽寫或手動輸入）"
                      className="input-field jp-text"
                    />
                  </div>
                ) : activeCard.recommendedTask.modality === 'contextual_cloze' && !revealed ? (
                  <div className="space-y-3">
                    <div className="text-xs text-sumi-500">
                      情境填空：先不看答案，依據上下文與中文意思回想空格中的自然日文表達
                    </div>
                    <p className="text-base jp-text font-medium">
                      {activeCard.exampleJa && activeCard.exampleJa.includes(activeCard.expressionJa)
                        ? activeCard.exampleJa.replace(activeCard.expressionJa, '（ ＿＿＿＿ ）')
                        : `情境提示：${activeCard.contextNoteZh || activeCard.meaningZh}`}
                    </p>
                    <p className="text-xs text-sumi-500">中文語意：{activeCard.meaningZh}</p>
                    <button
                      type="button"
                      onClick={() =>
                        playJapaneseSpeech({
                          textJa: activeCard.exampleJa || activeCard.expressionJa,
                        })
                      }
                      className="btn-secondary text-xs py-1.5"
                    >
                      <Volume2 className="w-3.5 h-3.5" /> 需要提示時聽整句語音
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="text-xl font-semibold jp-text">{activeCard.expressionJa}</div>
                      <button
                        type="button"
                        onClick={() => playJapaneseSpeech({ textJa: activeCard.expressionJa })}
                        className="btn-ghost"
                      >
                        <Volume2 className="w-4 h-4 text-sage-600" />
                      </button>
                    </div>
                    {activeCard.exampleJa && (
                      <p className="text-sm jp-text text-sumi-600 dark:text-sumi-300">
                        {activeCard.exampleJa}
                      </p>
                    )}
                  </div>
                )}

                {revealed && (
                  <div className="pt-3 border-t border-washi-300/80 dark:border-sumi-700 space-y-1.5 text-sm">
                    <div className="font-semibold jp-text text-base">
                      {activeCard.expressionJa}{' '}
                      <span className="text-xs font-normal text-sumi-500">
                        ({activeCard.readingHiragana})
                      </span>
                    </div>
                    <div>{activeCard.meaningZh}</div>
                    {activeCard.exampleJa && (
                      <div className="text-xs jp-text text-sumi-600 dark:text-sumi-300">
                        例：{activeCard.exampleJa}（{activeCard.exampleZh}）
                      </div>
                    )}
                    <div className="text-xs text-sumi-500">
                      語氣：{activeCard.register} · 來源：{activeCard.sourceLabel}
                    </div>
                  </div>
                )}
              </div>

              {!revealed ? (
                <button
                  type="button"
                  onClick={() => setRevealed(true)}
                  className="btn-primary w-full"
                >
                  顯示解答與自然例句
                </button>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-sumi-500 text-center">
                    誠實評估本次在「{DIM_LABELS[activeCard.recommendedTask.dimension]}」的表現（只會更新此維度）：
                  </p>
                  <div className="grid grid-cols-4 gap-2">
                    <button
                      type="button"
                      onClick={() => handleReviewSubmit('again')}
                      className="rounded-xl border border-clay-400/60 bg-clay-400/10 py-2.5 text-xs font-medium text-clay-500 hover:bg-clay-400/20"
                    >
                      沒想起 / 聽不出
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReviewSubmit('hard')}
                      className="btn-secondary text-xs py-2.5"
                    >
                      勉強反應
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReviewSubmit('good')}
                      className="btn-primary text-xs py-2.5"
                    >
                      自然掌握
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReviewSubmit('easy')}
                      className="rounded-xl bg-sage-700 text-white py-2.5 text-xs font-medium hover:bg-sage-600"
                    >
                      秒反應
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : vocabItems.length > 0 ? (
            <div className="card-surface p-6 text-center space-y-2 border-sage-400/60 bg-sage-50/50 dark:bg-sage-700/15">
              <div className="inline-flex items-center gap-1.5 text-sage-700 dark:text-sage-200 font-semibold text-sm">
                <Check className="w-4 h-4" /> 今日到期詞彙複習已全部完成！
              </div>
              <p className="text-xs text-sumi-500 max-w-md mx-auto leading-relaxed">
                為避免同一個詞在短期記憶內連續測驗四個維度而失真，每個表達每天最多安排 1 個維度；其餘維度已自動排程至隔天之後。若想手動重溫特定表達，可直接點擊下方清單。
              </p>
            </div>
          ) : (
            <div className="card-surface p-6 text-center text-sm text-sumi-500">
              目前詞彙庫為空。請先從自然聽力、AI 口說回饋或上方「手動新增表達」加入真實遇到的自然表達。
            </div>
          )}

          {/* Full Vocabulary 4D Matrix */}
          {vocabItems.length > 0 && (
            <div className="card-surface p-5 space-y-3">
              <h2 className="text-sm font-semibold">
                已儲存表達清單（共 {vocabItems.length} 筆 · 已晉升主動詞彙{' '}
                {vocabItems.filter((v) => v.isActiveVocab).length} 筆）
              </h2>
              <div className="space-y-2.5">
                {vocabItems.map((v) => (
                  <div
                    key={v.id}
                    className="rounded-xl border border-washi-300/80 dark:border-sumi-700 p-3.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveCardId(v.id);
                          setRevealed(false);
                        }}
                        className="text-left"
                      >
                        <span className="font-semibold jp-text text-sm">{v.expressionJa}</span>
                        <span className="text-xs text-sumi-500 ml-2">{v.meaningZh}</span>
                        {v.isActiveVocab && (
                          <span className="ml-2 text-[11px] px-2 py-0.5 rounded-full bg-sage-100 dark:bg-sage-700/40 text-sage-700 dark:text-sage-200">
                            主動詞彙
                          </span>
                        )}
                      </button>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => playJapaneseSpeech({ textJa: v.exampleJa || v.expressionJa })}
                          className="btn-ghost p-1.5"
                        >
                          <Volume2 className="w-3.5 h-3.5 text-sage-600" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await fetch(`/api/vocabulary?id=${v.id}`, { method: 'DELETE' });
                            loadAll();
                          }}
                          className="btn-ghost p-1.5 text-clay-500"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                      {(['reading', 'listening', 'instantUnderstanding', 'activeSpeaking'] as VocabDimensionKey[]).map(
                        (dim) => (
                          <div key={dim} className="space-y-1">
                            <div className="flex justify-between text-sumi-500">
                              <span>{DIM_LABELS[dim]}</span>
                              <span>{v.dimensions[dim].score}%</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-washi-200 dark:bg-sumi-700 overflow-hidden">
                              <div
                                className="h-full bg-sage-600 rounded-full"
                                style={{ width: `${v.dimensions[dim].score}%` }}
                              />
                            </div>
                          </div>
                        )
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== GRAMMAR WEAKNESS GRAPH ==================== */}
      {tab === 'grammar' && (
        <div className="space-y-3">
          <div className="rounded-xl bg-washi-200/60 dark:bg-sumi-800 px-4 py-3 text-xs text-sumi-600 dark:text-sumi-300">
            本系統不依 JLPT N5–N1 順序重教基礎文法，只記錄您實際在聽力或口說中卡關的弱點。需在「不同日期且不同情境」重複驗證至少 2 次才會標記為已掌握。
          </div>

          {grammarItems.map((g) => (
            <div key={g.id} className="card-surface p-5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold jp-text text-base">{g.patternJa}</span>
                  <span className="text-xs text-sumi-500 ml-2">{g.titleZh}</span>
                </div>
                <span
                  className={`text-xs px-2.5 py-0.5 rounded-full font-medium ${
                    g.status === 'mastered'
                      ? 'bg-sage-100 dark:bg-sage-700/40 text-sage-700 dark:text-sage-200'
                      : g.status === 'improving'
                        ? 'bg-indigojp-500/15 text-indigojp-500'
                        : 'bg-clay-400/15 text-clay-500'
                  }`}
                >
                  {g.status === 'mastered'
                    ? '已跨日驗證掌握'
                    : g.status === 'improving'
                      ? `改善中（已驗證 ${g.verifiedDates.length} 日 / ${g.verifiedContexts.length} 情境）`
                      : `活躍弱點（觸發 ${g.occurrenceCount} 次）`}
                </span>
              </div>

              <p className="text-xs text-sumi-600 dark:text-sumi-300 leading-relaxed">
                {g.explanationZh}
              </p>

              <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-3 text-xs space-y-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => playJapaneseSpeech({ textJa: g.naturalExampleJa })}
                    className="p-1 rounded-md hover:bg-washi-200 dark:hover:bg-sumi-700"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-sage-600" />
                  </button>
                  <span className="jp-text font-medium text-sm">{g.naturalExampleJa}</span>
                </div>
                <p className="text-sumi-500 jp-text pl-7">{g.naturalExampleReading}</p>
                <p className="text-sumi-600 dark:text-sumi-300 pl-7">{g.naturalExampleZh}</p>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleGrammarPractice(g.id, true)}
                  className="btn-secondary text-xs py-1.5"
                >
                  <Check className="w-3.5 h-3.5 text-sage-600" /> 今日已在真實語境正確理解／說出
                </button>
                <button
                  type="button"
                  onClick={() => handleGrammarPractice(g.id, false)}
                  className="btn-ghost text-xs py-1.5 text-clay-500"
                >
                  仍有混淆（保持追蹤）
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
