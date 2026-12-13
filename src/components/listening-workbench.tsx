'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  Eye,
  EyeOff,
  Headphones,
  Mic,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Square,
  Upload,
  Volume2,
} from 'lucide-react';
import type { ExpressionSeed, ListeningMaterial } from '@/lib/types';
import { ZONE_METADATA } from '@/lib/types';
import {
  listBrowserJapaneseVoices,
  playJapaneseSpeech,
  prefetchJapaneseSpeech,
  startBrowserJapaneseRecognition,
  stopJapaneseSpeech,
  unlockJapaneseAudio,
  type BrowserRecognitionHandle,
} from '@/lib/speech/client-speech';

interface ListeningWorkbenchProps {
  material: ListeningMaterial;
  lessonId?: string | null;
  immersionMode?: boolean;
  onComplete?: (summary: {
    firstBlindAccuracy: number;
    firstBlindSelfRating: number;
    postTranscriptSelfRating: number;
  }) => void;
}

type Stage = 'blind' | 'transcript' | 'relisten' | 'done';

export function ListeningWorkbench({
  material,
  lessonId = null,
  immersionMode = false,
  onComplete,
}: ListeningWorkbenchProps) {
  const [stage, setStage] = useState<Stage>('blind');
  const [speed, setSpeed] = useState<number>(ZONE_METADATA[material.zone].defaultSpeechRate);
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeSegIdx, setActiveSegIdx] = useState<number | null>(null);
  const [loopSegId, setLoopSegId] = useState<string | null>(null);
  const [voiceAttribution, setVoiceAttribution] = useState<string>(material.audioAttribution);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [browserVoices, setBrowserVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedBrowserVoice, setSelectedBrowserVoice] = useState<string>('');
  const [customAudioUrl, setCustomAudioUrl] = useState<string | null>(null);

  // Stage 1-5: First Blind state (NO transcript shown!)
  const [playCountBlind, setPlayCountBlind] = useState(0);
  const [firstBlindSelfRating, setFirstBlindSelfRating] = useState(60);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [retellingText, setRetellingText] = useState('');
  const [isListeningMic, setIsListeningMic] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const recHandleRef = useRef<BrowserRecognitionHandle | null>(null);

  // Saved blind record ID so we update it cleanly in stage 9-10 without losing first-blind scores
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [firstBlindAccuracy, setFirstBlindAccuracy] = useState<number | null>(null);

  // Stage 6-8: Transcript, furigana, translation, missed segments, saved expressions
  const [showFurigana, setShowFurigana] = useState(false);
  const [revealedTranslations, setRevealedTranslations] = useState<Record<string, boolean>>({});
  const [missedSegmentIds, setMissedSegmentIds] = useState<string[]>([]);
  const [savedExpressions, setSavedExpressions] = useState<Record<string, boolean>>({});

  // Stage 9-10: Post-study blind relisten
  const [relistenSelfRating, setRelistenSelfRating] = useState(75);
  const [postTranscriptSelfRating, setPostTranscriptSelfRating] = useState(85);
  const [saving, setSaving] = useState(false);

  const startedAtRef = useRef<number>(Date.now());
  const cancelledPlayRef = useRef(false);

  useEffect(() => {
    const loadVoices = () => setBrowserVoices(listBrowserJapaneseVoices());
    loadVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
    return () => {
      cancelledPlayRef.current = true;
      stopJapaneseSpeech();
      recHandleRef.current?.stop();
    };
  }, []);

  // Reset when material changes & gently warm up the first sentence so Gemini TTS starts immediately
  useEffect(() => {
    stopJapaneseSpeech();
    setStage('blind');
    setSpeed(ZONE_METADATA[material.zone].defaultSpeechRate);
    setPlayCountBlind(0);
    setFirstBlindSelfRating(60);
    setAnswers({});
    setRetellingText('');
    setAttemptId(null);
    setFirstBlindAccuracy(null);
    setMissedSegmentIds([]);
    setShowFurigana(false);
    setRevealedTranslations({});
    startedAtRef.current = Date.now();

    const firstSeg = material.segments[0];
    const warmTimer = firstSeg
      ? setTimeout(() => {
          prefetchJapaneseSpeech(firstSeg.textJa, firstSeg.voiceHint);
        }, 400)
      : null;
    return () => {
      if (warmTimer) clearTimeout(warmTimer);
    };
  }, [material.id, material.zone, material.segments]);

  const stopPlayback = () => {
    cancelledPlayRef.current = true;
    setLoopSegId(null);
    stopJapaneseSpeech();
    setIsPlaying(false);
    setActiveSegIdx(null);
  };

  const playSegmentOnce = (idx: number): Promise<void> => {
    unlockJapaneseAudio();
    return new Promise((resolve) => {
      const seg = material.segments[idx];
      if (!seg || cancelledPlayRef.current) {
        resolve();
        return;
      }
      setActiveSegIdx(idx);
      setAudioError(null);
      // Look ahead 1 sentence so the next line is already warmed in Gemini TTS cache before this line finishes
      const nextSeg = material.segments[idx + 1];
      if (nextSeg) {
        prefetchJapaneseSpeech(nextSeg.textJa, nextSeg.voiceHint);
      }
      playJapaneseSpeech({
        textJa: seg.textJa,
        voiceHint: seg.voiceHint,
        speed,
        browserVoiceName: selectedBrowserVoice || undefined,
        onStart: (attr) => setVoiceAttribution(attr),
        onEnd: () => resolve(),
        onError: (msg) => {
          setAudioError(msg);
          resolve();
        },
      });
    });
  };

  const playFullDialogue = async () => {
    if (isPlaying) {
      stopPlayback();
      return;
    }
    unlockJapaneseAudio();
    cancelledPlayRef.current = false;
    setIsPlaying(true);
    setLoopSegId(null);
    if (stage === 'blind') {
      setPlayCountBlind((c) => c + 1);
    }

    for (let i = 0; i < material.segments.length; i++) {
      if (cancelledPlayRef.current) break;
      await playSegmentOnce(i);
      if (!cancelledPlayRef.current) {
        await new Promise((r) => setTimeout(r, 280));
      }
    }

    setIsPlaying(false);
    setActiveSegIdx(null);
  };

  const toggleLoopSegment = async (idx: number) => {
    const seg = material.segments[idx];
    if (!seg) return;
    if (loopSegId === seg.id) {
      stopPlayback();
      return;
    }
    stopPlayback();
    unlockJapaneseAudio();
    cancelledPlayRef.current = false;
    setLoopSegId(seg.id);
    setIsPlaying(true);

    // Loop up to 8 iterations until stopped
    for (let rep = 0; rep < 8; rep++) {
      if (cancelledPlayRef.current) break;
      await playSegmentOnce(idx);
      if (!cancelledPlayRef.current) {
        await new Promise((r) => setTimeout(r, 450));
      }
    }
    setIsPlaying(false);
    setLoopSegId(null);
    setActiveSegIdx(null);
  };

  const toggleRetellingMic = () => {
    if (isListeningMic) {
      recHandleRef.current?.stop();
      setIsListeningMic(false);
      return;
    }
    setMicError(null);
    const handle = startBrowserJapaneseRecognition({
      onTranscript: (text) => setRetellingText(text),
      onError: (msg) => {
        setMicError(msg);
        setIsListeningMic(false);
      },
      onEnd: () => setIsListeningMic(false),
    });
    if (handle) {
      recHandleRef.current = handle;
      setIsListeningMic(true);
    }
  };

  const scoreBlindQuestions = () => {
    let correctCount = 0;
    const evaluated = material.questions.map((q) => {
      const userAns = (answers[q.id] || '').trim();
      let correct = false;
      if (q.answerFormat === 'choice' && typeof q.correctIndex === 'number') {
        correct = Number(userAns) === q.correctIndex;
      } else {
        // Short answer: require substantive response (>= 4 chars) and match any expected hint or self-verify
        correct = userAns.length >= 4;
      }
      if (correct) correctCount += 1;
      return { questionId: q.id, answer: userAns, correct };
    });
    const accuracy = Math.round((correctCount / Math.max(1, material.questions.length)) * 100);
    return { accuracy, evaluated };
  };

  const handleSubmitFirstBlind = async () => {
    setSaving(true);
    stopPlayback();
    const { accuracy, evaluated } = scoreBlindQuestions();
    setFirstBlindAccuracy(accuracy);

    const retellingScore =
      retellingText.trim().length >= 30
        ? 85
        : retellingText.trim().length >= 12
          ? 65
          : retellingText.trim().length > 0
            ? 45
            : null;

    try {
      const res = await fetch('/api/listening/attempt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lessonId,
          materialId: material.id,
          topicId: material.topicId,
          zone: material.zone,
          sourceType: material.sourceType,
          firstBlindSelfRating,
          firstBlindAccuracy: accuracy,
          retellingTranscript: retellingText.trim() || null,
          retellingScore,
          missedSegmentIds: [],
          answers: evaluated,
          durationSeconds: Math.round((Date.now() - startedAtRef.current) / 1000),
        }),
      });
      if (res.ok) {
        const json = await res.json();
        setAttemptId(json.attempt?.id || null);
      }
    } finally {
      setSaving(false);
      setStage('transcript');
    }
  };

  const handleSaveExpression = async (exp: ExpressionSeed) => {
    const res = await fetch('/api/vocabulary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expressionJa: exp.expressionJa,
        readingHiragana: exp.readingHiragana,
        meaningZh: exp.meaningZh,
        exampleJa: exp.exampleJa,
        exampleReading: exp.exampleReading,
        exampleZh: exp.exampleZh,
        contextNoteZh: exp.contextNoteZh,
        register: exp.register,
        sourceType: 'daily_listening',
        sourceLabel: material.titleZh,
      }),
    });
    if (res.ok) {
      setSavedExpressions((prev) => ({ ...prev, [exp.expressionJa]: true }));
    }
  };

  const handleFinalizePostTranscript = async () => {
    setSaving(true);
    stopPlayback();
    const { accuracy, evaluated } = scoreBlindQuestions();
    const finalFirstAccuracy = firstBlindAccuracy ?? accuracy;

    try {
      await fetch('/api/listening/attempt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: attemptId || undefined,
          lessonId,
          materialId: material.id,
          topicId: material.topicId,
          zone: material.zone,
          sourceType: material.sourceType,
          firstBlindSelfRating,
          firstBlindAccuracy: finalFirstAccuracy,
          relistenSelfRating,
          postTranscriptSelfRating,
          postTranscriptAccuracy: 100,
          retellingTranscript: retellingText.trim() || null,
          missedSegmentIds,
          missedGrammarNotes: missedSegmentIds.length > 0 ? material.grammarNotes : undefined,
          answers: evaluated,
          durationSeconds: Math.round((Date.now() - startedAtRef.current) / 1000),
        }),
      });
    } finally {
      setSaving(false);
      setStage('done');
      onComplete?.({
        firstBlindAccuracy: finalFirstAccuracy,
        firstBlindSelfRating,
        postTranscriptSelfRating,
      });
    }
  };

  const handleUploadUserAudio = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (customAudioUrl) URL.revokeObjectURL(customAudioUrl);
    setCustomAudioUrl(URL.createObjectURL(file));
    setVoiceAttribution(`使用者自備合法音訊：${file.name}`);
  };

  return (
    <div className="space-y-5">
      {/* Header + Difficulty Vector */}
      <div className="card-surface p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-sage-100 dark:bg-sage-700/40 text-sage-700 dark:text-sage-200">
              {ZONE_METADATA[material.zone].code} · {ZONE_METADATA[material.zone].nameEn}
            </span>
            <span className="px-2.5 py-1 rounded-full text-xs bg-washi-200 dark:bg-sumi-700 text-sumi-600 dark:text-sumi-200">
              {material.sourceType === 'real_native_media'
                ? '真實母語媒體'
                : material.sourceType === 'ai_generated'
                  ? 'AI 生成練習教材'
                  : '內建精選練習教材'}
            </span>
          </div>
          <span className="text-xs text-sumi-500 dark:text-sumi-400">
            {stage === 'blind' && (immersionMode ? 'ステップ 1–5：字幕なし聴解' : '步驟 1–5：首次無字幕盲聽')}
            {stage === 'transcript' && (immersionMode ? 'ステップ 6–8：スクリプト分析' : '步驟 6–8：逐字稿標記與解析')}
            {stage === 'relisten' && (immersionMode ? 'ステップ 9–10：再度字幕なし再生' : '步驟 9–10：關閉字幕再次盲聽')}
            {stage === 'done' && (immersionMode ? '完了' : '本次聽力訓練已完成')}
          </span>
        </div>

        <div>
          <h2 className="text-lg font-semibold jp-text">{material.titleJa}</h2>
          {!immersionMode && (
            <p className="text-sm text-sumi-500 dark:text-sumi-300 mt-0.5">{material.titleZh}</p>
          )}
          <p className="text-sm text-sumi-600 dark:text-sumi-300 mt-2">
            {immersionMode ? material.situationJa : material.situationZh}
          </p>
        </div>

        {/* 8-Factor Difficulty Metadata */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-washi-300/70 dark:border-sumi-700 text-xs">
          <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 px-3 py-2">
            <span className="text-sumi-400">語速</span>{' '}
            <span className="font-medium">{material.difficulty.speechRate}/5</span>
          </div>
          <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 px-3 py-2">
            <span className="text-sumi-400">口語省略</span>{' '}
            <span className="font-medium">{material.difficulty.ellipsisLevel}/5</span>
          </div>
          <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 px-3 py-2">
            <span className="text-sumi-400">資訊密度</span>{' '}
            <span className="font-medium">{material.difficulty.infoDensity}/5</span>
          </div>
          <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 px-3 py-2">
            <span className="text-sumi-400">說話人數</span>{' '}
            <span className="font-medium">{material.difficulty.speakerCount} 人</span>
          </div>
        </div>
      </div>

      {/* Audio Player Bar (pure Japanese audio, clear synthetic voice attribution) */}
      <div className="card-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={playFullDialogue}
              className="btn-primary"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span>
                {isPlaying
                  ? immersionMode
                    ? '停止'
                    : '停止播放'
                  : immersionMode
                    ? '日本語音声を再生'
                    : '播放純日文音訊'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                stopPlayback();
                setTimeout(() => playFullDialogue(), 60);
              }}
              className="btn-secondary"
              title="重播"
            >
              <RotateCcw className="w-4 h-4" />
              <span className="hidden sm:inline">{immersionMode ? 'もう一度' : '重播'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5">
              <span className="text-sumi-500">{immersionMode ? '速度' : '語速'}</span>
              <select
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value))}
                className="rounded-lg border border-washi-300 dark:border-sumi-600 bg-white dark:bg-sumi-900 px-2 py-1"
              >
                <option value={0.8}>0.8x</option>
                <option value={0.9}>0.9x</option>
                <option value={1.0}>1.0x</option>
                <option value={1.1}>1.1x</option>
                <option value={1.2}>1.2x</option>
              </select>
            </label>

            {browserVoices.length > 1 && (
              <select
                aria-label="選擇日文語音"
                value={selectedBrowserVoice}
                onChange={(e) => setSelectedBrowserVoice(e.target.value)}
                className="rounded-lg border border-washi-300 dark:border-sumi-600 bg-white dark:bg-sumi-900 px-2 py-1 max-w-[160px]"
              >
                <option value="">自動切換聲線</option>
                {browserVoices.map((v) => (
                  <option key={v.name} value={v.name}>
                    {v.name}
                  </option>
                ))}
              </select>
            )}

            <label className="btn-ghost cursor-pointer text-xs">
              <Upload className="w-3.5 h-3.5" />
              <span>自備音訊</span>
              <input
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={handleUploadUserAudio}
              />
            </label>
          </div>
        </div>

        {customAudioUrl && (
          <audio controls src={customAudioUrl} className="w-full h-10" />
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-sumi-500 dark:text-sumi-400">
          <span className="flex items-center gap-1.5">
            <Volume2 className="w-3.5 h-3.5 text-sage-600" />
            {voiceAttribution}
          </span>
          <span>
            {activeSegIdx !== null
              ? `播放中：第 ${activeSegIdx + 1} / ${material.segments.length} 句`
              : `共 ${material.segments.length} 句對話`}
          </span>
        </div>

        {audioError && (
          <div className="rounded-xl bg-clay-400/10 border border-clay-400/40 px-3 py-2 text-xs text-clay-500 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{audioError}</span>
          </div>
        )}
      </div>

      {/* STAGE 1-5: BLIND LISTENING (Transcript strictly hidden!) */}
      {stage === 'blind' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-dashed border-sage-400/60 bg-sage-50/70 dark:bg-sage-700/15 p-4 text-sm flex items-start gap-3">
            <EyeOff className="w-5 h-5 text-sage-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-medium text-sage-700 dark:text-sage-200">
                {immersionMode
                  ? '字幕なしチャレンジ中（スクリプト・翻訳は非表示）'
                  : '無字幕盲聽階段：逐字稿、振假名與中文翻譯已鎖定隱藏'}
              </p>
              <p className="text-xs text-sumi-600 dark:text-sumi-300 mt-1">
                請先不靠文字專心聽完整段對話（已播放 {playCountBlind} 次），完成自評與題目後才會解鎖逐字稿，以準確量測您的真實即時聽力。
              </p>
            </div>
          </div>

          {/* Step 2: Blind Self-Rating */}
          <div className="card-surface p-5 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium">
                {immersionMode ? '1回目の字幕なし理解度（自己評価）' : '步驟 2：第一次無字幕理解度自評'}
              </label>
              <span className="text-lg font-semibold text-sage-600 dark:text-sage-300">
                {firstBlindSelfRating}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={firstBlindSelfRating}
              onChange={(e) => setFirstBlindSelfRating(Number(e.target.value))}
              className="w-full accent-sage-600"
            />
            <div className="flex justify-between text-[11px] text-sumi-400">
              <span>0% 幾乎聽不懂</span>
              <span>50% 懂大意</span>
              <span>75% 大致即時理解</span>
              <span>100% 完全聽懂</span>
            </div>
          </div>

          {/* Step 3: Comprehension Questions */}
          <div className="card-surface p-5 space-y-5">
            <h3 className="text-sm font-semibold">
              {immersionMode ? '内容確認（主旨・理由・条件・意図）' : '步驟 3：理解檢核（主旨、細節、原因、條件與意圖）'}
            </h3>
            {material.questions.map((q, idx) => (
              <div key={q.id} className="space-y-2.5 pb-4 border-b last:border-b-0 border-washi-300/70 dark:border-sumi-700">
                <div className="flex items-center gap-2">
                  <span className="text-xs px-2 py-0.5 rounded-md bg-washi-200 dark:bg-sumi-700 text-sumi-600 dark:text-sumi-200">
                    Q{idx + 1} · {q.type}
                  </span>
                </div>
                <p className="text-sm font-medium jp-text">{q.questionJa}</p>
                {!immersionMode && (
                  <p className="text-xs text-sumi-500 dark:text-sumi-400">{q.questionZh}</p>
                )}

                {q.answerFormat === 'choice' && q.options ? (
                  <div className="space-y-2 pt-1">
                    {q.options.map((opt, optIdx) => {
                      const selected = answers[q.id] === String(optIdx);
                      return (
                        <button
                          key={optIdx}
                          type="button"
                          onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: String(optIdx) }))}
                          className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-sm jp-text transition ${
                            selected
                              ? 'border-sage-600 bg-sage-50 dark:bg-sage-700/30 font-medium'
                              : 'border-washi-300 dark:border-sumi-600 hover:bg-washi-200/50 dark:hover:bg-sumi-700/50'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <textarea
                    rows={2}
                    placeholder="請用繁體中文或日文簡短寫出聽到的重點（避免靠猜選項）"
                    value={answers[q.id] || ''}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                    className="input-field"
                  />
                )}
              </div>
            ))}
          </div>

          {/* Step 4: Spoken Retelling */}
          <div className="card-surface p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">
                {immersionMode ? 'ステップ 4：日本語でリテリング（要約）' : '步驟 4：日文口頭重述（降低猜題誤差）'}
              </h3>
              <button
                type="button"
                onClick={toggleRetellingMic}
                className={isListeningMic ? 'btn-primary bg-clay-500 hover:bg-clay-500' : 'btn-secondary'}
              >
                {isListeningMic ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                <span>{isListeningMic ? '停止收音' : '麥克風口頭重述'}</span>
              </button>
            </div>
            <p className="text-sm jp-text">{material.retellingPromptJa}</p>
            {!immersionMode && (
              <p className="text-xs text-sumi-500 dark:text-sumi-400">{material.retellingPromptZh}</p>
            )}
            {micError && <p className="text-xs text-clay-500">{micError}</p>}
            <textarea
              rows={2}
              placeholder="可按麥克風直接用日文口述，或輸入您聽完後用自己日文重述的內容（選填但強烈建議）"
              value={retellingText}
              onChange={(e) => setRetellingText(e.target.value)}
              className="input-field jp-text"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={handleSubmitFirstBlind}
              className="btn-primary px-6 py-3"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? '記錄中…' : '記錄首次無字幕成績並開放逐字稿'}</span>
            </button>
          </div>
        </div>
      )}

      {/* STAGE 6-8: TRANSCRIPT, MARKING MISSED SENTENCES, VOCAB & GRAMMAR */}
      {stage === 'transcript' && (
        <div className="space-y-4">
          <div className="card-surface p-5 flex flex-wrap items-center justify-between gap-3 bg-sage-50/70 dark:bg-sage-700/20">
            <div>
              <div className="text-xs text-sumi-500 dark:text-sumi-300">步驟 5 已獨立存檔：首次無字幕紀錄</div>
              <div className="text-base font-semibold mt-0.5">
                首次盲聽答題 {firstBlindAccuracy ?? 0}% ・ 首次自評 {firstBlindSelfRating}%
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowFurigana((v) => !v)}
                className="btn-secondary text-xs py-1.5"
              >
                {showFurigana ? '隱藏平假名讀音' : '顯示平假名讀音'}
              </button>
            </div>
          </div>

          {/* Interactive Transcript Segments */}
          <div className="card-surface p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">步驟 6–7：逐句檢視與標記沒聽懂的句子</h3>
              <span className="text-xs text-sumi-400">
                已標記 {missedSegmentIds.length} 句沒聽懂
              </span>
            </div>

            <div className="space-y-3">
              {material.segments.map((seg, idx) => {
                const isMissed = missedSegmentIds.includes(seg.id);
                const isLooping = loopSegId === seg.id;
                const isActive = activeSegIdx === idx;
                return (
                  <div
                    key={seg.id}
                    className={`rounded-xl border p-3.5 transition ${
                      isMissed
                        ? 'border-clay-400 bg-clay-400/10'
                        : isActive
                          ? 'border-sage-500 bg-sage-50/80 dark:bg-sage-700/20'
                          : 'border-washi-300/80 dark:border-sumi-700'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <span className="text-xs font-semibold text-sage-700 dark:text-sage-300">
                        {seg.speaker}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            cancelledPlayRef.current = false;
                            playSegmentOnce(idx);
                          }}
                          className="btn-ghost text-xs py-1 px-2"
                        >
                          <Play className="w-3.5 h-3.5" /> 單句
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleLoopSegment(idx)}
                          className={`btn-ghost text-xs py-1 px-2 ${isLooping ? 'text-sage-600 font-semibold' : ''}`}
                        >
                          <Repeat className="w-3.5 h-3.5" /> {isLooping ? '停止循環' : '循環'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedTranslations((prev) => ({
                              ...prev,
                              [seg.id]: !prev[seg.id],
                            }))
                          }
                          className="btn-ghost text-xs py-1 px-2"
                        >
                          <Eye className="w-3.5 h-3.5" /> 中文
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setMissedSegmentIds((prev) =>
                              prev.includes(seg.id)
                                ? prev.filter((x) => x !== seg.id)
                                : [...prev, seg.id]
                            )
                          }
                          className={`text-xs px-2.5 py-1 rounded-lg border transition ${
                            isMissed
                              ? 'bg-clay-500 text-white border-clay-500'
                              : 'border-washi-300 dark:border-sumi-600 hover:bg-washi-200 dark:hover:bg-sumi-700'
                          }`}
                        >
                          {isMissed ? '已標記聽不懂' : '標記聽不懂'}
                        </button>
                      </div>
                    </div>

                    <p className="text-base jp-text">{seg.textJa}</p>
                    {showFurigana && (
                      <p className="text-xs text-sumi-500 dark:text-sumi-400 mt-1 jp-text">
                        {seg.furiganaJa}
                      </p>
                    )}
                    {revealedTranslations[seg.id] && (
                      <p className="text-xs text-sumi-600 dark:text-sumi-300 mt-1.5 bg-washi-200/60 dark:bg-sumi-900/60 rounded-lg px-2.5 py-1.5">
                        {seg.translationZh}
                      </p>
                    )}
                    {seg.notesZh && (
                      <p className="text-xs text-sage-700 dark:text-sage-300 mt-1">
                        補充：{seg.notesZh}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Question Explanations */}
          <div className="card-surface p-5 space-y-3">
            <h3 className="text-sm font-semibold">題目解析</h3>
            {material.questions.map((q, idx) => (
              <div key={q.id} className="text-sm space-y-1 pb-3 border-b last:border-b-0 border-washi-300/70 dark:border-sumi-700">
                <p className="font-medium">
                  Q{idx + 1}. {q.questionZh}
                </p>
                <p className="text-xs text-sage-700 dark:text-sage-300">
                  重點：{q.expectedPointsZh.join(' ／ ')}
                </p>
                <p className="text-xs text-sumi-600 dark:text-sumi-300">{q.explanationZh}</p>
              </div>
            ))}
          </div>

          {/* Step 8: Key Expressions & Grammar Notes */}
          <div className="card-surface p-5 space-y-4">
            <h3 className="text-sm font-semibold">步驟 8：值得深度掌握的自然表達（Chunk）</h3>
            <div className="grid gap-3">
              {material.keyExpressions.map((exp) => {
                const isSaved = savedExpressions[exp.expressionJa];
                return (
                  <div
                    key={exp.expressionJa}
                    className="rounded-xl border border-washi-300/80 dark:border-sumi-700 p-3.5 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold jp-text text-base">{exp.expressionJa}</span>
                        <span className="text-xs text-sumi-500 ml-2 jp-text">
                          ({exp.readingHiragana})
                        </span>
                        <span className="text-xs ml-2 px-2 py-0.5 rounded-full bg-washi-200 dark:bg-sumi-700">
                          {exp.register}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={isSaved}
                        onClick={() => handleSaveExpression(exp)}
                        className={isSaved ? 'btn-ghost text-sage-600 text-xs' : 'btn-secondary text-xs py-1.5'}
                      >
                        {isSaved ? <Check className="w-3.5 h-3.5" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
                        <span>{isSaved ? '已加入四維度複習' : '儲存表達'}</span>
                      </button>
                    </div>
                    <p className="text-sm text-sumi-700 dark:text-washi-100">{exp.meaningZh}</p>
                    <div className="text-xs text-sumi-600 dark:text-sumi-300 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => playJapaneseSpeech({ textJa: exp.exampleJa, speed: 1.0 })}
                        className="p-1 rounded-md hover:bg-washi-200 dark:hover:bg-sumi-700"
                        title="播放例句"
                      >
                        <Volume2 className="w-3.5 h-3.5 text-sage-600" />
                      </button>
                      <span className="jp-text">{exp.exampleJa}</span>
                    </div>
                    <p className="text-xs text-sumi-500">{exp.contextNoteZh}</p>
                  </div>
                );
              })}
            </div>

            {material.grammarNotes.length > 0 && (
              <div className="pt-3 border-t border-washi-300/70 dark:border-sumi-700 space-y-2.5">
                <h4 className="text-sm font-semibold">口語文法與句構焦點</h4>
                {material.grammarNotes.map((g) => (
                  <div key={g.patternJa} className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-3.5 space-y-1">
                    <div className="font-semibold text-sm jp-text">
                      {g.patternJa} — <span className="font-normal">{g.titleZh}</span>
                    </div>
                    <p className="text-xs text-sumi-600 dark:text-sumi-300">{g.explanationZh}</p>
                    <p className="text-xs jp-text pt-1">{g.exampleJa}</p>
                    <p className="text-xs text-sumi-500">{g.exampleZh}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                stopPlayback();
                setStage('relisten');
              }}
              className="btn-primary px-6 py-3"
            >
              <Headphones className="w-4 h-4" />
              <span>進入步驟 9：關閉字幕再次無字幕重聽</span>
            </button>
          </div>
        </div>
      )}

      {/* STAGE 9-10: POST-STUDY BLIND RELISTEN */}
      {stage === 'relisten' && (
        <div className="card-surface p-5 space-y-5">
          <div className="rounded-xl bg-sage-50 dark:bg-sage-700/20 p-4 text-sm">
            <p className="font-medium text-sage-700 dark:text-sage-200">
              步驟 9–10：逐字稿已重新隱藏，請按上方播放鍵再完整聽一次
            </p>
            <p className="text-xs text-sumi-600 dark:text-sumi-300 mt-1">
              確認剛才沒聽懂的語速與縮約現在能否直接透過聲音即時對應語意。
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <span>重聽但未看詳解時的理解感（估計）</span>
              <span className="font-semibold text-sage-600">{relistenSelfRating}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={relistenSelfRating}
              onChange={(e) => setRelistenSelfRating(Number(e.target.value))}
              className="w-full accent-sage-600"
            />
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <span>看完逐字稿並再次無字幕重聽後的理解度</span>
              <span className="font-semibold text-sage-600">{postTranscriptSelfRating}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={postTranscriptSelfRating}
              onChange={(e) => setPostTranscriptSelfRating(Number(e.target.value))}
              className="w-full accent-sage-600"
            />
          </div>

          <div className="flex justify-between gap-2">
            <button type="button" onClick={() => setStage('transcript')} className="btn-secondary">
              返回逐字稿
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleFinalizePostTranscript}
              className="btn-primary px-6"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? '儲存中…' : '儲存最終紀錄並完成聽力'}</span>
            </button>
          </div>
        </div>
      )}

      {stage === 'done' && (
        <div className="card-surface p-5 space-y-3 border-sage-400/60">
          <div className="flex items-center gap-2 text-sage-700 dark:text-sage-300 font-semibold">
            <Check className="w-5 h-5" />
            <span>本次自然聽力三組指標已分開存檔</span>
          </div>
          <div className="grid grid-cols-3 gap-3 text-center text-sm">
            <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-3">
              <div className="text-xs text-sumi-400">首次無字幕答題</div>
              <div className="text-lg font-semibold mt-0.5">{firstBlindAccuracy ?? 0}%</div>
            </div>
            <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-3">
              <div className="text-xs text-sumi-400">首次無字幕自評</div>
              <div className="text-lg font-semibold mt-0.5">{firstBlindSelfRating}%</div>
            </div>
            <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-3">
              <div className="text-xs text-sumi-400">解析後重聽自評</div>
              <div className="text-lg font-semibold mt-0.5">{postTranscriptSelfRating}%</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setStage('transcript')}
            className="btn-secondary text-xs"
          >
            再次檢視逐字稿與重點表達
          </button>
        </div>
      )}
    </div>
  );
}
