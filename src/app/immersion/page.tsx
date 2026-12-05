'use client';

import React, { useEffect, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Eye,
  EyeOff,
  Film,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import type { ImmersionItem, ImmersionMediaType, Zone } from '@/lib/types';
import { ZONE_METADATA } from '@/lib/types';
import { playJapaneseSpeech } from '@/lib/speech/client-speech';

export default function ImmersionPage() {
  const [items, setItems] = useState<ImmersionItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  // Create form state
  const [title, setTitle] = useState('');
  const [mediaType, setMediaType] = useState<ImmersionMediaType>('drama');
  const [zone, setZone] = useState<Zone>('zone2');
  const [sourceUrl, setSourceUrl] = useState('');
  const [rawTranscript, setRawTranscript] = useState('');
  const [formatHint, setFormatHint] = useState<'txt' | 'srt' | 'vtt'>('txt');
  const [notesZh, setNotesZh] = useState('');
  const [saving, setSaving] = useState(false);

  // Active viewer state
  const [hideSubtitles, setHideSubtitles] = useState(false);
  const [localAudioUrl, setLocalAudioUrl] = useState<string | null>(null);
  const [generatingPack, setGeneratingPack] = useState(false);
  const [packMsg, setPackMsg] = useState<string | null>(null);
  const [offlineCandidates, setOfflineCandidates] = useState<string[]>([]);
  const [aiExpressions, setAiExpressions] = useState<
    Array<{
      expressionJa: string;
      readingHiragana: string;
      meaningZh: string;
      exampleJa: string;
      contextNoteZh: string;
    }>
  >([]);
  const [savedExp, setSavedExp] = useState<Record<string, boolean>>({});

  const loadItems = async () => {
    const res = await fetch('/api/immersion', { cache: 'no-store' });
    if (res.ok) {
      const json = await res.json();
      setItems(json.items || []);
      if (!selectedId && json.items?.length > 0) {
        setSelectedId(json.items[0].id);
      }
    }
  };

  useEffect(() => {
    loadItems();
  }, []);

  const activeItem = items.find((i) => i.id === selectedId) || null;

  const handleSubtitleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setRawTranscript(text);
    if (!title) setTitle(file.name.replace(/\.(srt|vtt|txt)$/i, ''));
    if (file.name.toLowerCase().endsWith('.srt')) setFormatHint('srt');
    else if (file.name.toLowerCase().endsWith('.vtt')) setFormatHint('vtt');
    else setFormatHint('txt');
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const res = await fetch('/api/immersion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          mediaType,
          zone,
          sourceUrl: sourceUrl.trim() || null,
          rawTranscript,
          formatHint,
          notesZh,
        }),
      });
      const json = await res.json();
      if (json.ok && json.item) {
        setItems((prev) => [json.item, ...prev]);
        setSelectedId(json.item.id);
        setShowCreate(false);
        setTitle('');
        setSourceUrl('');
        setRawTranscript('');
        setNotesZh('');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleMissed = async (segId: string) => {
    if (!activeItem) return;
    const nextMissed = activeItem.missedSegmentIds.includes(segId)
      ? activeItem.missedSegmentIds.filter((x) => x !== segId)
      : [...activeItem.missedSegmentIds, segId];
    const res = await fetch(`/api/immersion/${activeItem.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ missedSegmentIds: nextMissed }),
    });
    if (res.ok) {
      const json = await res.json();
      setItems((prev) => prev.map((it) => (it.id === activeItem.id ? json.item : it)));
    }
  };

  const handleUpdateComprehension = async (pct: number) => {
    if (!activeItem) return;
    const res = await fetch(`/api/immersion/${activeItem.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ unassistedComprehensionPct: pct, progressPct: Math.max(activeItem.progressPct, 50) }),
    });
    if (res.ok) {
      const json = await res.json();
      setItems((prev) => prev.map((it) => (it.id === activeItem.id ? json.item : it)));
    }
  };

  const handleGenerateStudyPack = async () => {
    if (!activeItem) return;
    setGeneratingPack(true);
    setPackMsg(null);
    setOfflineCandidates([]);
    setAiExpressions([]);
    try {
      const res = await fetch(`/api/immersion/${activeItem.id}/generate`, {
        method: 'POST',
      });
      const json = await res.json();
      if (!json.ok) {
        setPackMsg(json.error || '無法呼叫 AI 生成練習題');
        if (json.offlineCandidates?.length) {
          setOfflineCandidates(json.offlineCandidates);
        }
        return;
      }
      setItems((prev) => prev.map((it) => (it.id === activeItem.id ? json.item : it)));
      setAiExpressions(json.extractedExpressions || []);
      setPackMsg(`已依據真實媒體內容生成理解題、口說題與重點表達（${json.provider}）。`);
    } finally {
      setGeneratingPack(false);
    }
  };

  const handleSaveChunk = async (exp: {
    expressionJa: string;
    readingHiragana?: string;
    meaningZh?: string;
    exampleJa?: string;
    contextNoteZh?: string;
  }) => {
    if (!activeItem) return;
    const res = await fetch('/api/vocabulary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expressionJa: exp.expressionJa,
        readingHiragana: exp.readingHiragana || exp.expressionJa,
        meaningZh: exp.meaningZh || '（來自真實媒體，請補上個人理解筆記）',
        exampleJa: exp.exampleJa || exp.expressionJa,
        exampleReading: exp.readingHiragana || exp.expressionJa,
        exampleZh: exp.meaningZh || '',
        contextNoteZh: exp.contextNoteZh || `擷取自真實媒體：${activeItem.title}`,
        register: 'neutral',
        sourceType: 'immersion_media',
        sourceLabel: activeItem.title,
      }),
    });
    if (res.ok) {
      setSavedExp((p) => ({ ...p, [exp.expressionJa]: true }));
    }
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/immersion/${id}`, { method: 'DELETE' });
    setItems((prev) => prev.filter((i) => i.id !== id));
    if (selectedId === id) setSelectedId(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs px-2.5 py-0.5 rounded-full bg-indigojp-500/15 text-indigojp-500 font-medium mb-1">
            <Film className="w-3.5 h-3.5" /> 真實母語媒體庫（與 AI 練習教材分開標示）
          </div>
          <h1 className="text-2xl font-semibold">Immersion Library</h1>
          <p className="text-xs text-sumi-500 mt-1">
            管理你觀看的日本真人日劇、YouTube、Podcast、TXT/SRT/VTT 字幕檔與自備合法音訊。本系統絕不繞過 DRM 或平台權限，支援手動匯入字幕與逐句精讀。
          </p>
        </div>
        <button type="button" onClick={() => setShowCreate((v) => !v)} className="btn-primary">
          <Plus className="w-4 h-4" />
          <span>新增真實媒體教材</span>
        </button>
      </div>

      {/* Add Media Form */}
      {showCreate && (
        <form onSubmit={handleCreate} className="card-surface p-5 space-y-4">
          <h2 className="text-base font-semibold">匯入真實日文媒體／字幕</h2>
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="text-xs text-sumi-500 block mb-1">標題（例：日劇第 3 集、生活 Podcast EP.42）</label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="輸入教材名稱"
                className="input-field"
              />
            </div>
            <div>
              <label className="text-xs text-sumi-500 block mb-1">媒體類型</label>
              <select
                value={mediaType}
                onChange={(e) => setMediaType(e.target.value as ImmersionMediaType)}
                className="input-field"
              >
                <option value="drama">日本真人日劇</option>
                <option value="youtube">YouTube 影片</option>
                <option value="podcast">Podcast</option>
                <option value="subtitle_file">字幕檔（TXT / SRT / VTT）</option>
                <option value="transcript">自貼日文逐字稿</option>
                <option value="user_audio">自備合法音訊</option>
                <option value="rss_podcast">公開合法 RSS</option>
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-sumi-500 block mb-1">預估自然日語難度 Zone</label>
              <select
                value={zone}
                onChange={(e) => setZone(e.target.value as Zone)}
                className="input-field"
              >
                {(['zone1', 'zone2', 'zone3', 'zone4'] as Zone[]).map((z) => (
                  <option key={z} value={z}>
                    {ZONE_METADATA[z].code} — {ZONE_METADATA[z].nameEn}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs text-sumi-500 block mb-1">來源連結（選填，僅作個人書籤紀錄）</label>
              <input
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://..."
                className="input-field"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs text-sumi-500">日文逐字稿或字幕內容（支援直接匯入 .txt / .srt / .vtt）</label>
              <label className="btn-secondary text-xs py-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>匯入 TXT / SRT / VTT 檔</span>
                <input
                  type="file"
                  accept=".txt,.srt,.vtt"
                  className="hidden"
                  onChange={handleSubtitleFileUpload}
                />
              </label>
            </div>
            <textarea
              rows={5}
              value={rawTranscript}
              onChange={(e) => setRawTranscript(e.target.value)}
              placeholder="貼上日文逐字稿或 SRT/VTT 字幕內容（每行一句，或含時間軸皆可自動解析）"
              className="input-field jp-text"
            />
          </div>

          <div>
            <label className="text-xs text-sumi-500 block mb-1">學習備註（選填）</label>
            <input
              value={notesZh}
              onChange={(e) => setNotesZh(e.target.value)}
              placeholder="例：先完全無字幕看過一次，這段兩人語速很快"
              className="input-field"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="btn-secondary">
              取消
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? '解析並儲存中…' : '建立真實媒體教材'}
            </button>
          </div>
        </form>
      )}

      {/* Library Grid */}
      {items.length === 0 ? (
        <div className="card-surface p-8 text-center space-y-2">
          <p className="text-sm font-medium">尚未新增任何真實日文媒體</p>
          <p className="text-xs text-sumi-500">
            點擊右上角「新增真實媒體教材」，匯入你正在看的日劇字幕（SRT/VTT）或 Podcast 逐字稿，開始建立屬於你的真實沉浸庫。
          </p>
        </div>
      ) : (
        <div className="grid md:grid-cols-3 gap-4 items-start">
          {/* Left list */}
          <div className="space-y-2">
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSelectedId(item.id);
                  setPackMsg(null);
                  setOfflineCandidates([]);
                  setAiExpressions([]);
                }}
                className={`w-full text-left rounded-2xl border p-3.5 transition ${
                  item.id === activeItem?.id
                    ? 'border-sage-600 bg-sage-50 dark:bg-sage-700/25'
                    : 'border-washi-300 dark:border-sumi-700 bg-washi-50 dark:bg-sumi-800'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] text-sumi-500">
                  <span>
                    {item.mediaType} · {item.zone.toUpperCase()}
                  </span>
                  <span>
                    {item.unassistedComprehensionPct !== null
                      ? `無字幕 ${item.unassistedComprehensionPct}%`
                      : '未自評'}
                  </span>
                </div>
                <div className="text-sm font-medium mt-1 line-clamp-2">{item.title}</div>
                <div className="text-[11px] text-sumi-400 mt-1">
                  {item.segments.length} 句 · 標記 {item.missedSegmentIds.length} 句沒聽懂
                </div>
              </button>
            ))}
          </div>

          {/* Right detail workbench */}
          {activeItem && (
            <div className="md:col-span-2 card-surface p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-indigojp-500/15 text-indigojp-500 font-medium">
                    真實母語媒體 · {activeItem.mediaType}
                  </span>
                  <h2 className="text-lg font-semibold mt-1">{activeItem.title}</h2>
                  {activeItem.notesZh && (
                    <p className="text-xs text-sumi-500 mt-0.5">{activeItem.notesZh}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete(activeItem.id)}
                  className="btn-ghost text-clay-500 text-xs"
                  title="刪除教材"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              {/* Unassisted comprehension tracker */}
              <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-3.5 space-y-2">
                <div className="flex justify-between text-xs">
                  <span>無字幕首次理解程度紀錄</span>
                  <span className="font-semibold text-sage-600">
                    {activeItem.unassistedComprehensionPct ?? 50}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={activeItem.unassistedComprehensionPct ?? 50}
                  onChange={(e) => handleUpdateComprehension(Number(e.target.value))}
                  className="w-full accent-sage-600"
                />
              </div>

              {/* Optional local legal audio player + controls */}
              <div className="flex flex-wrap items-center gap-2">
                <label className="btn-secondary text-xs py-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>載入本機合法音訊檔播放</span>
                  <input
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      if (localAudioUrl) URL.revokeObjectURL(localAudioUrl);
                      setLocalAudioUrl(URL.createObjectURL(f));
                    }}
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setHideSubtitles((v) => !v)}
                  className="btn-secondary text-xs py-1.5"
                >
                  {hideSubtitles ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  <span>{hideSubtitles ? '顯示逐字稿' : '隱藏字幕（盲聽模式）'}</span>
                </button>

                <button
                  type="button"
                  disabled={generatingPack}
                  onClick={handleGenerateStudyPack}
                  className="btn-primary text-xs py-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{generatingPack ? '解析中…' : '依此媒體生成理解題與口說練習'}</span>
                </button>
              </div>

              {localAudioUrl && <audio controls src={localAudioUrl} className="w-full h-10" />}

              {packMsg && (
                <div className="rounded-xl bg-sage-50 dark:bg-sage-700/20 px-3.5 py-2.5 text-xs text-sage-700 dark:text-sage-200">
                  {packMsg}
                </div>
              )}

              {/* Offline extracted candidate expressions */}
              {offlineCandidates.length > 0 && (
                <div className="rounded-xl border border-washi-300 dark:border-sumi-700 p-3.5 space-y-2">
                  <div className="text-xs font-semibold">本機規則提取之高頻口語候選詞（未呼叫外部 AI）：</div>
                  <div className="flex flex-wrap gap-1.5">
                    {offlineCandidates.map((cand) => (
                      <button
                        key={cand}
                        type="button"
                        disabled={savedExp[cand]}
                        onClick={() => handleSaveChunk({ expressionJa: cand })}
                        className="text-xs px-2.5 py-1 rounded-full bg-washi-200 dark:bg-sumi-700 hover:bg-sage-100 jp-text inline-flex items-center gap-1"
                      >
                        {savedExp[cand] ? <Check className="w-3 h-3 text-sage-600" /> : <BookmarkPlus className="w-3 h-3" />}
                        <span>{cand}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* AI generated expressions + questions + speaking prompt */}
              {aiExpressions.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold">從此媒體提取的重點自然表達</div>
                  {aiExpressions.map((exp) => (
                    <div
                      key={exp.expressionJa}
                      className="rounded-xl border border-washi-300/80 dark:border-sumi-700 p-3 text-xs flex flex-wrap justify-between gap-2"
                    >
                      <div>
                        <span className="font-semibold jp-text text-sm">{exp.expressionJa}</span>
                        <span className="text-sumi-500 ml-2">{exp.meaningZh}</span>
                        <p className="text-sumi-500 mt-0.5">{exp.contextNoteZh}</p>
                      </div>
                      <button
                        type="button"
                        disabled={savedExp[exp.expressionJa]}
                        onClick={() => handleSaveChunk(exp)}
                        className="btn-secondary text-xs py-1"
                      >
                        {savedExp[exp.expressionJa] ? '已加入 SRS' : '加入複習'}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {activeItem.generatedQuestions.length > 0 && (
                <div className="rounded-xl bg-washi-100 dark:bg-sumi-900/60 p-4 space-y-2 text-xs">
                  <div className="font-semibold">根據此媒體生成的理解問題</div>
                  {activeItem.generatedQuestions.map((q, idx) => (
                    <div key={q.id} className="space-y-0.5">
                      <p className="font-medium jp-text">
                        Q{idx + 1}. {q.questionJa}
                      </p>
                      <p className="text-sumi-500">{q.questionZh}</p>
                    </div>
                  ))}
                  {activeItem.generatedSpeakingPromptJa && (
                    <div className="pt-2 border-t border-washi-300/70 dark:border-sumi-700">
                      <div className="font-semibold text-sage-700 dark:text-sage-300">延伸口說題</div>
                      <p className="jp-text mt-0.5">{activeItem.generatedSpeakingPromptJa}</p>
                      <p className="text-sumi-500">{activeItem.generatedSpeakingPromptZh}</p>
                    </div>
                  )}
                </div>
              )}

              {/* Segment-by-segment viewer */}
              {!hideSubtitles && (
                <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                  {activeItem.segments.length === 0 ? (
                    <p className="text-xs text-sumi-500">尚未匯入逐字稿句段。</p>
                  ) : (
                    activeItem.segments.map((seg) => {
                      const missed = activeItem.missedSegmentIds.includes(seg.id);
                      return (
                        <div
                          key={seg.id}
                          className={`rounded-xl border p-3 text-sm flex items-start justify-between gap-2 ${
                            missed
                              ? 'border-clay-400 bg-clay-400/10'
                              : 'border-washi-300/80 dark:border-sumi-700'
                          }`}
                        >
                          <div className="space-y-0.5">
                            <div className="text-[11px] text-sumi-400">
                              {seg.speaker}
                              {typeof seg.startSec === 'number' && ` · ${Math.floor(seg.startSec)}s`}
                            </div>
                            <p className="jp-text">{seg.textJa}</p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => playJapaneseSpeech({ textJa: seg.textJa })}
                              className="btn-ghost p-1.5"
                              title="語音朗讀"
                            >
                              <Volume2 className="w-3.5 h-3.5 text-sage-600" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleMissed(seg.id)}
                              className={`text-[11px] px-2 py-1 rounded-lg border ${
                                missed
                                  ? 'bg-clay-500 text-white border-clay-500'
                                  : 'border-washi-300 dark:border-sumi-600'
                              }`}
                            >
                              {missed ? '沒聽懂' : '標記'}
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
