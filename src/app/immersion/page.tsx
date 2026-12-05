'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Eye,
  EyeOff,
  Film,
  Headphones,
  Plus,
  Radio,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  Youtube,
} from 'lucide-react';
import type { ImmersionItem, ImmersionMediaType, Zone } from '@/lib/types';
import { ZONE_METADATA } from '@/lib/types';
import { playJapaneseSpeech } from '@/lib/speech/client-speech';
import { extractYouTubeVideoId, type PodcastRssEpisode } from '@/lib/services/immersion-parser';

const REAL_MEDIA_TIPS = [
  {
    label: '真人日文 Podcast（YUYUの日本語Podcast）',
    rssUrl: 'https://anchor.fm/s/41d2e844/podcast/rss',
    zone: 'zone2' as Zone,
    desc: '自然語速、生活話題與文化閒聊，100% 真人母語者（適合 N2 進階盲聽）。',
  },
  {
    label: '真人日文 Podcast（Nihongo con Teppei Z）',
    rssUrl: 'https://nihongoconteppeiz.com/feed/podcast/',
    zone: 'zone2' as Zone,
    desc: '中高階單人自然日語聊天，每集 10 分鐘左右，極適合通勤無字幕訓練。',
  },
];

export default function ImmersionPage() {
  const [items, setItems] = useState<ImmersionItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [createTab, setCreateTab] = useState<'manual' | 'rss'>('manual');

  // Create form state
  const [title, setTitle] = useState('');
  const [mediaType, setMediaType] = useState<ImmersionMediaType>('youtube');
  const [zone, setZone] = useState<Zone>('zone2');
  const [sourceUrl, setSourceUrl] = useState('');
  const [audioUrl, setAudioUrl] = useState('');
  const [rawTranscript, setRawTranscript] = useState('');
  const [formatHint, setFormatHint] = useState<'txt' | 'srt' | 'vtt'>('txt');
  const [notesZh, setNotesZh] = useState('');
  const [saving, setSaving] = useState(false);

  // RSS importer state
  const [rssUrl, setRssUrl] = useState('');
  const [rssLoading, setRssLoading] = useState(false);
  const [rssError, setRssError] = useState<string | null>(null);
  const [rssChannel, setRssChannel] = useState<string>('');
  const [rssEpisodes, setRssEpisodes] = useState<PodcastRssEpisode[]>([]);

  // Active viewer state
  const [hideSubtitles, setHideSubtitles] = useState(false);
  const [blindVideoMask, setBlindVideoMask] = useState(false);
  const [localAudioUrl, setLocalAudioUrl] = useState<string | null>(null);
  const [audioRate, setAudioRate] = useState<number>(1.0);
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

  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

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

  useEffect(() => {
    if (audioPlayerRef.current) {
      audioPlayerRef.current.playbackRate = audioRate;
    }
  }, [audioRate, selectedId, localAudioUrl]);

  const activeItem = items.find((i) => i.id === selectedId) || null;
  const activeYoutubeId = extractYouTubeVideoId(activeItem?.sourceUrl);
  const effectiveAudioUrl = localAudioUrl || activeItem?.audioUrl || null;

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
          audioUrl: audioUrl.trim() || null,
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
        setAudioUrl('');
        setRawTranscript('');
        setNotesZh('');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleFetchRss = async (overrideUrl?: string) => {
    const target = (overrideUrl || rssUrl).trim();
    if (!target) return;
    setRssUrl(target);
    setRssLoading(true);
    setRssError(null);
    setRssEpisodes([]);
    try {
      const res = await fetch('/api/immersion/rss', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ feedUrl: target }),
      });
      const json = await res.json();
      if (!json.ok) {
        setRssError(json.error || '讀取公開 Podcast RSS 失敗');
        return;
      }
      setRssChannel(json.channelTitle || 'Japanese Podcast');
      setRssEpisodes(json.episodes || []);
    } catch {
      setRssError('連線異常，無法讀取 RSS');
    } finally {
      setRssLoading(false);
    }
  };

  const handleImportRssEpisode = async (ep: PodcastRssEpisode) => {
    setSaving(true);
    try {
      const res = await fetch('/api/immersion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `${rssChannel ? `${rssChannel}：` : ''}${ep.title}`.slice(0, 150),
          mediaType: 'rss_podcast',
          zone,
          sourceUrl: rssUrl.trim() || null,
          audioUrl: ep.audioUrl,
          rawTranscript: '',
          notesZh: ep.description || `公開日文 Podcast 真人音檔（${ep.pubDate}）`,
        }),
      });
      const json = await res.json();
      if (json.ok && json.item) {
        setItems((prev) => [json.item, ...prev]);
        setSelectedId(json.item.id);
        setShowCreate(false);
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
      body: JSON.stringify({
        unassistedComprehensionPct: pct,
        progressPct: Math.max(activeItem.progressPct, 50),
      }),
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
            <Film className="w-3.5 h-3.5" /> 100% 真人母語影音沉浸庫（與 AI 教材明確分開）
          </div>
          <h1 className="text-2xl font-semibold">Immersion Library</h1>
          <p className="text-xs text-sumi-500 mt-1">
            直接內嵌日本真人 YouTube 影片（附盲聽遮罩防偷看字幕）或匯入公開日文 Podcast 真人 MP3 音檔，用最自然的真實日語練耳。
          </p>
        </div>
        <button type="button" onClick={() => setShowCreate((v) => !v)} className="btn-primary">
          <Plus className="w-4 h-4" />
          <span>新增真人影片 / Podcast</span>
        </button>
      </div>

      {/* Add Media Form */}
      {showCreate && (
        <div className="card-surface p-5 space-y-4">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setCreateTab('manual')}
              className={createTab === 'manual' ? 'btn-primary text-xs' : 'btn-secondary text-xs'}
            >
              <Youtube className="w-3.5 h-3.5" /> 貼上 YouTube / 日劇字幕 / 逐字稿
            </button>
            <button
              type="button"
              onClick={() => setCreateTab('rss')}
              className={createTab === 'rss' ? 'btn-primary text-xs' : 'btn-secondary text-xs'}
            >
              <Radio className="w-3.5 h-3.5" /> 匯入公開日文 Podcast 真人音檔 (RSS)
            </button>
          </div>

          {createTab === 'rss' ? (
            <div className="space-y-4">
              <div className="space-y-2">
                <p className="text-xs text-sumi-500">
                  一鍵試用公開真人日文 Podcast（非動漫、自然日常語速），或貼上你喜歡的公開 Podcast RSS 網址：
                </p>
                <div className="grid sm:grid-cols-2 gap-2">
                  {REAL_MEDIA_TIPS.map((tip) => (
                    <button
                      key={tip.rssUrl}
                      type="button"
                      onClick={() => {
                        setZone(tip.zone);
                        handleFetchRss(tip.rssUrl);
                      }}
                      className="rounded-xl border border-washi-300 dark:border-sumi-700 p-3 text-left hover:border-sage-500 transition text-xs space-y-1"
                    >
                      <div className="font-semibold text-sage-700 dark:text-sage-300">{tip.label}</div>
                      <div className="text-sumi-500">{tip.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="url"
                  value={rssUrl}
                  onChange={(e) => setRssUrl(e.target.value)}
                  placeholder="貼上公開 Podcast RSS 網址（https://...）"
                  className="input-field sm:flex-1"
                />
                <button
                  type="button"
                  disabled={rssLoading || !rssUrl.trim()}
                  onClick={() => handleFetchRss()}
                  className="btn-primary shrink-0"
                >
                  {rssLoading ? '讀取集數中…' : '載入 Podcast 集數'}
                </button>
              </div>

              {rssError && <p className="text-xs text-clay-500">{rssError}</p>}

              {rssEpisodes.length > 0 && (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  <div className="text-xs font-semibold text-sage-700 dark:text-sage-300">
                    {rssChannel}（最新 {rssEpisodes.length} 集真人音檔）
                  </div>
                  {rssEpisodes.map((ep, idx) => (
                    <div
                      key={`${ep.audioUrl}-${idx}`}
                      className="rounded-xl border border-washi-300/80 dark:border-sumi-700 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-medium jp-text">{ep.title}</div>
                        {ep.description && (
                          <div className="text-sumi-500 line-clamp-1 mt-0.5">{ep.description}</div>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleImportRssEpisode(ep)}
                        className="btn-primary text-xs py-1.5 shrink-0"
                      >
                        匯入這集（真人音檔）
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="grid sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="text-xs text-sumi-500 block mb-1">標題（例：東京生活 Vlog、日劇第 3 集）</label>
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
                    <option value="youtube">YouTube 真人影片（自動內嵌播放）</option>
                    <option value="drama">日本真人日劇</option>
                    <option value="podcast">Podcast</option>
                    <option value="subtitle_file">字幕檔（TXT / SRT / VTT）</option>
                    <option value="transcript">自貼日文逐字稿</option>
                    <option value="user_audio">自備合法音訊</option>
                  </select>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-sumi-500 block mb-1">
                    YouTube 影片網址（貼上即可直接在 App 內播放＋開啟盲聽遮罩）
                  </label>
                  <input
                    type="url"
                    value={sourceUrl}
                    onChange={(e) => setSourceUrl(e.target.value)}
                    placeholder="https://www.youtube.com/watch?v=..."
                    className="input-field"
                  />
                </div>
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
              </div>

              <div>
                <label className="text-xs text-sumi-500 block mb-1">公開音訊直連網址 MP3（選填）</label>
                <input
                  type="url"
                  value={audioUrl}
                  onChange={(e) => setAudioUrl(e.target.value)}
                  placeholder="https://.../episode.mp3"
                  className="input-field"
                />
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs text-sumi-500">
                    日文逐字稿或字幕（選填；支援匯入 .txt / .srt / .vtt，不填也能直接播影片／Podcast 盲聽）
                  </label>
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
                  rows={4}
                  value={rawTranscript}
                  onChange={(e) => setRawTranscript(e.target.value)}
                  placeholder="可先留空純盲聽影片/Podcast，之後再貼上字幕做逐句分析"
                  className="input-field jp-text"
                />
              </div>

              <div>
                <label className="text-xs text-sumi-500 block mb-1">學習備註（選填）</label>
                <input
                  value={notesZh}
                  onChange={(e) => setNotesZh(e.target.value)}
                  placeholder="例：先開盲聽遮罩聽前 5 分鐘，記錄聽不懂的片段"
                  className="input-field"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowCreate(false)} className="btn-secondary">
                  取消
                </button>
                <button type="submit" disabled={saving} className="btn-primary">
                  {saving ? '儲存中…' : '建立真實媒體教材'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Library Grid */}
      {items.length === 0 ? (
        <div className="card-surface p-8 text-center space-y-3">
          <p className="text-sm font-medium">尚未新增任何真人日文影片或 Podcast</p>
          <p className="text-xs text-sumi-500 max-w-md mx-auto leading-relaxed">
            點右上角「新增真人影片 / Podcast」，可以直接一鍵載入公開日文 Podcast 真人音檔，或貼上你平常看的日本 YouTube Vlog／街頭訪問網址在 App 內盲聽！
          </p>
          <button
            type="button"
            onClick={() => {
              setShowCreate(true);
              setCreateTab('rss');
            }}
            className="btn-primary text-xs"
          >
            <Radio className="w-4 h-4" /> 立即試聽公開真人日文 Podcast
          </button>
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
                  setLocalAudioUrl(null);
                  setBlindVideoMask(false);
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
                  {extractYouTubeVideoId(item.sourceUrl)
                    ? 'YouTube 真人影片'
                    : item.audioUrl
                      ? 'Podcast 真人音檔'
                      : `${item.segments.length} 句逐字稿`}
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
                    100% 真人母語媒體 · {activeItem.mediaType}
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

              {/* Embedded Real YouTube Player with Blind Listening Cover */}
              {activeYoutubeId && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-sage-700 dark:text-sage-300 flex items-center gap-1.5">
                      <Youtube className="w-4 h-4" /> 真人母語 YouTube 內嵌播放
                    </span>
                    <button
                      type="button"
                      onClick={() => setBlindVideoMask((v) => !v)}
                      className="btn-secondary text-xs py-1"
                    >
                      {blindVideoMask ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      <span>{blindVideoMask ? '掀開畫面與字幕' : '蓋上盲聽遮罩（只聽聲音）'}</span>
                    </button>
                  </div>
                  <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-black">
                    <iframe
                      className="w-full h-full"
                      src={`https://www.youtube.com/embed/${activeYoutubeId}?playsinline=1&cc_load_policy=0&rel=0`}
                      title={activeItem.title}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                    {blindVideoMask && (
                      <div className="absolute inset-0 bg-sumi-900/95 flex flex-col items-center justify-center p-6 text-center text-washi-100 pointer-events-none">
                        <Headphones className="w-10 h-10 text-sage-400 mb-3" />
                        <p className="text-sm font-semibold">盲聽模式進行中（畫面與影片內嵌字幕已遮蔽）</p>
                        <p className="text-xs text-washi-300 mt-1">
                          請專心靠耳朵聽真人日語語調與語速；聽完後點右上角「掀開畫面與字幕」核對。
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Real Native Podcast / Uploaded Audio Player with Speed Control */}
              {effectiveAudioUrl && (
                <div className="rounded-xl bg-sage-50/70 dark:bg-sage-700/15 border border-sage-300/60 p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-sage-700 dark:text-sage-200 flex items-center gap-1.5">
                      <Headphones className="w-4 h-4" /> 真人原音播放器
                    </span>
                    <div className="flex items-center gap-1">
                      {[0.8, 0.9, 1.0, 1.1, 1.2].map((rate) => (
                        <button
                          key={rate}
                          type="button"
                          onClick={() => setAudioRate(rate)}
                          className={`px-2 py-0.5 rounded-md text-[11px] ${
                            audioRate === rate
                              ? 'bg-sage-600 text-white'
                              : 'bg-washi-200 dark:bg-sumi-700'
                          }`}
                        >
                          {rate}x
                        </button>
                      ))}
                    </div>
                  </div>
                  <audio
                    ref={audioPlayerRef}
                    controls
                    preload="metadata"
                    src={effectiveAudioUrl}
                    className="w-full h-10"
                  />
                </div>
              )}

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

              {/* Controls */}
              <div className="flex flex-wrap items-center gap-2">
                <label className="btn-secondary text-xs py-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>載入本機合法音訊檔</span>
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

                {activeItem.segments.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setHideSubtitles((v) => !v)}
                      className="btn-secondary text-xs py-1.5"
                    >
                      {hideSubtitles ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      <span>{hideSubtitles ? '顯示逐字稿' : '隱藏字幕'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={generatingPack}
                      onClick={handleGenerateStudyPack}
                      className="btn-primary text-xs py-1.5"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{generatingPack ? '解析中…' : '依逐字稿生成理解題與口說練習'}</span>
                    </button>
                  </>
                )}
              </div>

              {packMsg && (
                <div className="rounded-xl bg-sage-50 dark:bg-sage-700/20 px-3.5 py-2.5 text-xs text-sage-700 dark:text-sage-200">
                  {packMsg}
                </div>
              )}

              {offlineCandidates.length > 0 && (
                <div className="rounded-xl border border-washi-300 dark:border-sumi-700 p-3.5 space-y-2">
                  <div className="text-xs font-semibold">本機規則提取之高頻口語候選詞：</div>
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
              {!hideSubtitles && activeItem.segments.length > 0 && (
                <div className="space-y-2 max-h-[400px] overflow-y-auto pr-1">
                  {activeItem.segments.map((seg) => {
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
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
