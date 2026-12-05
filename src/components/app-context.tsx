'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { LearnerProfile } from '@/lib/types';
import type { PublicCapabilities } from '@/lib/ai/config';
import type { BudgetStatus } from '@/lib/ai/budget';
import type { CloudSyncStatus } from '@/lib/db/firestore-sync';

interface AppContextValue {
  profile: LearnerProfile | null;
  capabilities: PublicCapabilities | null;
  budget: BudgetStatus | null;
  cloudSync: CloudSyncStatus | null;
  pinRequired: boolean;
  authenticated: boolean;
  loading: boolean;
  isOnline: boolean;
  refreshAppState: () => Promise<void>;
  patchProfile: (patch: Partial<LearnerProfile>) => Promise<LearnerProfile | null>;
}

const AppContext = createContext<AppContextValue>({
  profile: null,
  capabilities: null,
  budget: null,
  cloudSync: null,
  pinRequired: false,
  authenticated: true,
  loading: true,
  isOnline: true,
  refreshAppState: async () => undefined,
  patchProfile: async () => null,
});

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [profile, setProfile] = useState<LearnerProfile | null>(null);
  const [capabilities, setCapabilities] = useState<PublicCapabilities | null>(null);
  const [budget, setBudget] = useState<BudgetStatus | null>(null);
  const [cloudSync, setCloudSync] = useState<CloudSyncStatus | null>(null);
  const [pinRequired, setPinRequired] = useState(false);
  const [authenticated, setAuthenticated] = useState(true);
  const [loading, setLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(true);

  const applyTheme = useCallback((mode: 'light' | 'dark') => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('dark', mode === 'dark');
  }, []);

  const refreshAppState = useCallback(async () => {
    try {
      const healthRes = await fetch('/api/health', { cache: 'no-store' });
      let isAuthed = true;
      if (healthRes.ok) {
        const hJson = await healthRes.json();
        setCapabilities(hJson.capabilities || null);
        setBudget(hJson.budget || null);
        setCloudSync(hJson.cloudSync || null);
        setPinRequired(Boolean(hJson.pinRequired));
        isAuthed = hJson.authenticated !== false;
        setAuthenticated(isAuthed);
      }

      if (isAuthed) {
        const profRes = await fetch('/api/profile', { cache: 'no-store' });
        if (profRes.ok) {
          const pJson = await profRes.json();
          if (pJson.profile) {
            setProfile(pJson.profile);
            applyTheme(pJson.profile.themeMode);
          }
        }
      }
    } catch {
      // keep existing state when offline
    } finally {
      setLoading(false);
    }
  }, [applyTheme]);

  const patchProfile = useCallback(
    async (patch: Partial<LearnerProfile>): Promise<LearnerProfile | null> => {
      try {
        const res = await fetch('/api/profile', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        if (!res.ok) return null;
        const json = await res.json();
        if (json.profile) {
          setProfile(json.profile);
          applyTheme(json.profile.themeMode);
          return json.profile as LearnerProfile;
        }
        return null;
      } catch {
        return null;
      }
    },
    [applyTheme]
  );

  useEffect(() => {
    refreshAppState();
    if (typeof window !== 'undefined') {
      setIsOnline(navigator.onLine);
      const onOnline = () => setIsOnline(true);
      const onOffline = () => setIsOnline(false);
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);

      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('/sw.js').catch(() => undefined);
      }

      return () => {
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
      };
    }
  }, [refreshAppState]);

  return (
    <AppContext.Provider
      value={{
        profile,
        capabilities,
        budget,
        cloudSync,
        pinRequired,
        authenticated,
        loading,
        isOnline,
        refreshAppState,
        patchProfile,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  return useContext(AppContext);
}
