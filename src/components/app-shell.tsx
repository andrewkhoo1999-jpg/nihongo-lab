'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BookOpen,
  Compass,
  Film,
  Headphones,
  Home,
  LineChart,
  Mic,
  Moon,
  MoreHorizontal,
  Settings,
  Sun,
  WifiOff,
  X,
} from 'lucide-react';
import { useApp } from './app-context';
import { ZONE_METADATA } from '@/lib/types';

interface NavItem {
  href: string;
  labelZh: string;
  labelJa: string;
  icon: React.ComponentType<{ className?: string }>;
  mobilePrimary?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { href: '/', labelZh: '今日課程', labelJa: 'ホーム', icon: Home, mobilePrimary: true },
  { href: '/listening', labelZh: '自然聽力', labelJa: 'リスニング', icon: Headphones, mobilePrimary: true },
  { href: '/speaking', labelZh: 'AI 口說', labelJa: 'スピーキング', icon: Mic, mobilePrimary: true },
  { href: '/immersion', labelZh: '真實媒體', labelJa: 'イマージョン', icon: Film, mobilePrimary: false },
  { href: '/review', labelZh: '詞彙與文法', labelJa: '復習', icon: BookOpen, mobilePrimary: true },
  { href: '/progress', labelZh: '學習進度', labelJa: '進捗', icon: LineChart, mobilePrimary: false },
  { href: '/settings', labelZh: '個人設定', labelJa: '設定', icon: Settings, mobilePrimary: false },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { profile, budget, isOnline, pinRequired, authenticated, patchProfile, refreshAppState } = useApp();
  const [moreOpen, setMoreOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinErr, setPinErr] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const isJa = Boolean(profile?.immersionMode);
  const currentZone = profile?.currentZone || 'zone2';

  const handleUnlockPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinInput.trim()) return;
    setUnlocking(true);
    setPinErr(null);
    try {
      const res = await fetch('/api/auth/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pinInput }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setPinErr(json.error || '密碼錯誤');
        return;
      }
      setPinInput('');
      await refreshAppState();
    } finally {
      setUnlocking(false);
    }
  };

  if (pinRequired && !authenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-washi-100 dark:bg-sumi-900 px-4">
        <form onSubmit={handleUnlockPin} className="card-surface p-7 max-w-sm w-full space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-sage-600 text-white flex items-center justify-center font-jp font-semibold text-lg">
              語
            </div>
            <div>
              <h1 className="font-semibold text-lg">日本語 Lab</h1>
              <p className="text-xs text-sumi-500">個人學習空間已啟用密碼保護</p>
            </div>
          </div>
          <div>
            <label className="text-xs text-sumi-500 block mb-1.5">請輸入您的個人存取密碼（APP_ACCESS_PIN）</label>
            <input
              type="password"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="輸入密碼解鎖"
              autoFocus
              className="input-field"
            />
          </div>
          {pinErr && <p className="text-xs text-clay-500">{pinErr}</p>}
          <button type="submit" disabled={unlocking} className="btn-primary w-full">
            {unlocking ? '驗證中…' : '解鎖並同步學習紀錄'}
          </button>
        </form>
      </div>
    );
  }

  const isActive = (href: string) =>
    href === '/' ? pathname === '/' : pathname.startsWith(href);

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-washi-100 dark:bg-sumi-900 text-sumi-800 dark:text-washi-100">
      {/* Desktop Left Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 border-r border-washi-300/80 dark:border-sumi-700 bg-washi-50/90 dark:bg-sumi-800/95 px-4 py-6">
        <div className="px-2 mb-6">
          <Link href="/" className="block">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-sage-600 text-white flex items-center justify-center font-jp font-semibold text-lg">
                語
              </div>
              <div>
                <div className="font-semibold tracking-tight text-base leading-tight">
                  日本語 Lab
                </div>
                <div className="text-[11px] text-sumi-400">
                  Japanese Immersion Lab
                </div>
              </div>
            </div>
          </Link>
          <div className="mt-4 rounded-xl bg-sage-50 dark:bg-sumi-700/60 px-3 py-2 text-xs text-sage-700 dark:text-sage-200 flex items-center justify-between">
            <span className="font-medium">{ZONE_METADATA[currentZone].code}</span>
            <span className="truncate ml-2 opacity-80">
              {isJa ? ZONE_METADATA[currentZone].nameJa : ZONE_METADATA[currentZone].nameEn}
            </span>
          </div>
        </div>

        <nav className="flex-1 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                  active
                    ? 'bg-sage-600 text-white shadow-sm'
                    : 'text-sumi-600 dark:text-sumi-200 hover:bg-washi-200/70 dark:hover:bg-sumi-700/70'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{isJa ? item.labelJa : item.labelZh}</span>
              </Link>
            );
          })}

          <Link
            href="/diagnostic"
            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              isActive('/diagnostic')
                ? 'bg-sage-600 text-white shadow-sm'
                : 'text-sumi-600 dark:text-sumi-200 hover:bg-washi-200/70 dark:hover:bg-sumi-700/70'
            }`}
          >
            <Compass className="w-4 h-4 shrink-0" />
            <span>{isJa ? 'レベル診断' : '初始能力診斷'}</span>
          </Link>
        </nav>

        <div className="pt-4 border-t border-washi-300/70 dark:border-sumi-700 space-y-2">
          <button
            type="button"
            onClick={() => patchProfile({ immersionMode: !isJa })}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs bg-washi-200/70 dark:bg-sumi-700/70 hover:bg-washi-300/60 dark:hover:bg-sumi-600 transition"
          >
            <span>{isJa ? '全日本語モード：ON' : '全日文沉浸模式'}</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                isJa ? 'bg-sage-600 text-white' : 'bg-washi-300 dark:bg-sumi-600'
              }`}
            >
              {isJa ? 'JP' : '繁中'}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              patchProfile({ themeMode: profile?.themeMode === 'dark' ? 'light' : 'dark' })
            }
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs hover:bg-washi-200/70 dark:hover:bg-sumi-700/70 transition"
          >
            <span>{profile?.themeMode === 'dark' ? (isJa ? 'ライトモード' : '切換淺色模式') : (isJa ? 'ダークモード' : '切換深色模式')}</span>
            {profile?.themeMode === 'dark' ? (
              <Sun className="w-4 h-4" />
            ) : (
              <Moon className="w-4 h-4" />
            )}
          </button>
        </div>
      </aside>

      {/* Mobile Top Bar (respects iOS Dynamic Island / Notch Safe Area) */}
      <header className="md:hidden sticky top-0 z-30 flex items-center justify-between px-4 pb-3 pt-[calc(env(safe-area-inset-top)+0.75rem)] bg-washi-50/95 dark:bg-sumi-800/95 backdrop-blur border-b border-washi-300/80 dark:border-sumi-700">
        <Link href="/" className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-sage-600 text-white flex items-center justify-center font-jp font-semibold text-sm">
            語
          </div>
          <span className="font-semibold text-sm">日本語 Lab</span>
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-sage-100 dark:bg-sumi-700 text-sage-700 dark:text-sage-200">
            {ZONE_METADATA[currentZone].code}
          </span>
        </Link>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => patchProfile({ immersionMode: !isJa })}
            className="px-2.5 py-1 rounded-lg text-xs border border-washi-300 dark:border-sumi-600"
          >
            {isJa ? 'JP' : '繁中'}
          </button>
          <button
            type="button"
            aria-label="切換深淺模式"
            onClick={() =>
              patchProfile({ themeMode: profile?.themeMode === 'dark' ? 'light' : 'dark' })
            }
            className="p-1.5 rounded-lg hover:bg-washi-200 dark:hover:bg-sumi-700"
          >
            {profile?.themeMode === 'dark' ? (
              <Sun className="w-4 h-4" />
            ) : (
              <Moon className="w-4 h-4" />
            )}
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 md:pl-64 pb-24 md:pb-10 min-w-0">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-4">
          {!isOnline && (
            <div className="rounded-xl border border-clay-400/50 bg-clay-400/10 px-4 py-3 text-xs sm:text-sm flex items-center gap-2.5">
              <WifiOff className="w-4 h-4 text-clay-500 shrink-0" />
              <span>
                {isJa
                  ? '現在オフラインです。保存済みの教材とローカル機能は利用できますが、オンラインAI・音声認識は一時停止されます。'
                  : '目前網路中斷（離線狀態）。您仍可使用已儲存教材與瀏覽器本機功能，外部 AI 服務與線上語音辨識將暫時無法呼叫。'}
              </span>
            </div>
          )}

          {budget?.warningMessageZh && (
            <div className="rounded-xl border border-clay-400/60 bg-clay-400/10 px-4 py-3 text-xs sm:text-sm text-sumi-700 dark:text-washi-100">
              {budget.warningMessageZh}
            </div>
          )}

          {children}
        </div>
      </main>

      {/* Mobile Compact Bottom Navigation (respects iOS Home Indicator Safe Area) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-washi-50/95 dark:bg-sumi-800/95 backdrop-blur border-t border-washi-300/80 dark:border-sumi-700 px-2 pt-1.5 pb-[calc(env(safe-area-inset-bottom)+0.375rem)]">
        <div className="grid grid-cols-5 gap-1 max-w-md mx-auto">
          {NAV_ITEMS.filter((i) => i.mobilePrimary).map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center py-1.5 rounded-xl text-[11px] transition ${
                  active
                    ? 'text-sage-600 dark:text-sage-300 font-semibold'
                    : 'text-sumi-500 dark:text-sumi-400'
                }`}
              >
                <Icon className="w-5 h-5 mb-0.5" />
                <span className="truncate max-w-full">{isJa ? item.labelJa : item.labelZh}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className="flex flex-col items-center justify-center py-1.5 rounded-xl text-[11px] text-sumi-500 dark:text-sumi-400"
          >
            <MoreHorizontal className="w-5 h-5 mb-0.5" />
            <span>{isJa ? 'その他' : '更多'}</span>
          </button>
        </div>
      </nav>

      {/* Mobile More Drawer */}
      {moreOpen && (
        <div className="md:hidden fixed inset-0 z-50 bg-black/40 flex items-end" onClick={() => setMoreOpen(false)}>
          <div
            className="w-full rounded-t-3xl bg-washi-50 dark:bg-sumi-800 p-5 space-y-2 border-t border-washi-300 dark:border-sumi-700"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2">
              <span className="text-sm font-semibold">{isJa ? 'その他のメニュー' : '更多功能'}</span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="p-1.5 rounded-lg hover:bg-washi-200 dark:hover:bg-sumi-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {[
              ...NAV_ITEMS.filter((i) => !i.mobilePrimary),
              { href: '/diagnostic', labelZh: '初始能力診斷', labelJa: 'レベル診断', icon: Compass },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMoreOpen(false)}
                  className="flex items-center gap-3 px-4 py-3 rounded-xl hover:bg-washi-200/70 dark:hover:bg-sumi-700 text-sm"
                >
                  <Icon className="w-4 h-4 text-sage-600 dark:text-sage-300" />
                  <span>{isJa ? item.labelJa : item.labelZh}</span>
                </Link>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
