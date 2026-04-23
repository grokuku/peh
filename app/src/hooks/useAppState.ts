import { useState, useCallback, useEffect } from 'react';
import type { 
  CompressionProfile, 
  Library,
  GlobalStats,
  LibraryStats,
  GlobalSettings
} from '@/types';

const emptyDefault: Omit<CompressionProfile, 'id' | 'createdAt' | 'updatedAt'> = {
  name: '',
  description: '',
  type: 'ENCODE',
  noCrop: false,
  cleanForceFlag: false,
  noStreamsRename: false,
  noFilterRemux: false,
  noGrowthRemux: false,
  noBackup: false,
  forceEncode: false,
};

export { emptyDefault };

export function useAppState() {
  const [profiles, setProfiles] = useState<CompressionProfile[]>([]);
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [error, setError] = useState<string | null>(null);
  
  const [globalStats, setGlobalStats] = useState<GlobalStats>({
    total: 0,
    UNTESTED: 0,
    SIZE_OK: 0,
    SHOULD_COMPRESS: 0,
    COMPRESSING: 0,
    BYPASSED: 0,
    FORCE_COMPRESS: 0,
    ERROR: 0,
    totalOriginalSize: 0,
    totalCompressedSize: 0,
    totalSpaceSaved: 0
  });
  const [libraryStats, setLibraryStats] = useState<Record<string, LibraryStats>>({});
  const [settings, setSettings] = useState<GlobalSettings | null>(null);

  // --- FETCH DATA (Load from database) ---
  const fetchData = useCallback(async () => {
    setError(null);
    try {
      // Fetch all endpoints in parallel and parse JSON concurrently
      const [libsRes, statsRes, libStatsRes, profilesRes, settingsRes] = await Promise.all([
        fetch('/api/libraries').then(async r => r.ok ? { ok: true, data: await r.json() } : { ok: false, status: r.status }),
        fetch('/api/stats').then(async r => r.ok ? { ok: true, data: await r.json() } : { ok: false, status: r.status }),
        fetch('/api/libraries/stats').then(async r => r.ok ? { ok: true, data: await r.json() } : { ok: false, status: r.status }),
        fetch('/api/profiles').then(async r => r.ok ? { ok: true, data: await r.json() } : { ok: false, status: r.status }),
        fetch('/api/settings').then(async r => r.ok ? { ok: true, data: await r.json() } : { ok: false, status: r.status }),
      ]);
      if (!libsRes.ok) throw new Error(`Failed to load libraries: ${libsRes.status}`);
      if (!statsRes.ok) throw new Error(`Failed to load stats: ${statsRes.status}`);
      if (!libStatsRes.ok) throw new Error(`Failed to load library stats: ${libStatsRes.status}`);
      if (!profilesRes.ok) throw new Error(`Failed to load profiles: ${profilesRes.status}`);
      setLibraries(libsRes.data);
      setGlobalStats(statsRes.data);
      setLibraryStats(libStatsRes.data);
      setProfiles(profilesRes.data);
      setSettings(settingsRes.ok ? settingsRes.data : null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error loading initial data';
      console.error(message, err);
      setError(message);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // --- PROFILE ACTIONS (Connected to database) ---
  const addProfile = useCallback(async (profile: Omit<CompressionProfile, 'id' | 'createdAt' | 'updatedAt'>) => {
    try {
      const res = await fetch('/api/profiles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profile),
      });
      if (!res.ok) throw new Error(`Failed to create profile: ${res.status}`);
      const newProfile = await res.json();
      setProfiles(prev => [...prev, newProfile]);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error adding profile';
      console.error(message, err);
      setError(message);
      throw err;
    }
  }, []);

  const updateProfile = useCallback(async (id: string, updates: Partial<CompressionProfile>) => {
    try {
      const res = await fetch(`/api/profiles/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      if (!res.ok) throw new Error(`Failed to update profile: ${res.status}`);
      const updatedProfile = await res.json();
      setProfiles(prev => prev.map(p => p.id === id ? updatedProfile : p));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error updating profile';
      console.error(message, err);
      setError(message);
      throw err;
    }
  }, []);

  const deleteProfile = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/profiles/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`Failed to delete profile: ${res.status}`);
      setProfiles(prev => prev.filter(p => p.id !== id));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error deleting profile';
      console.error(message, err);
      setError(message);
      throw err;
    }
  }, []);

  // --- LIBRARY ACTIONS (Connected to database) ---
  const addLibrary = useCallback(async (library: Omit<Library, 'id' | 'videoCount' | 'totalSize' | 'createdAt' | 'updatedAt'>) => {
    try {
      const res = await fetch('/api/libraries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(library),
      });
      if (!res.ok) throw new Error(`Failed to create library: ${res.status}`);
      const newLib = await res.json();
      setLibraries(prev => [...prev, newLib]);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error adding library';
      console.error(message, err);
      setError(message);
      throw err;
    }
  }, []);

  const updateLibrary = useCallback(async (id: string, updates: Partial<Library>) => {
    try {
      const res = await fetch(`/api/libraries/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      if (!res.ok) throw new Error(`Failed to update library: ${res.status}`);
      const updatedLib = await res.json();
      setLibraries(prev => prev.map(l => l.id === id ? updatedLib : l));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error updating library';
      console.error(message, err);
      setError(message);
      throw err;
    }
  }, []);

  const deleteLibrary = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/libraries/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`Failed to delete library: ${res.status}`);
      setLibraries(prev => prev.filter(l => l.id !== id));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error deleting library';
      console.error(message, err);
      setError(message);
      throw err;
    }
  }, []);

  const scanLibrary = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/libraries/${id}/scan`, { method: 'POST' });
      if (!res.ok) throw new Error(`Failed to queue scan: ${res.status}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error sending scan command';
      console.error(message, err);
      setError(message);
    }
  }, []);

  // --- VIDEO ACTIONS ---
  const setVideoOverride = useCallback(async (videoId: string, status: 'BYPASSED' | 'FORCE_COMPRESS') => {
    try {
      const res = await fetch(`/api/videos/${videoId}/override`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error(`Failed to override video: ${res.status}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error overriding video';
      console.error(message, err);
      setError(message);
    }
  }, []);

  const setVideoOverrideBulk = useCallback(async (videoIds: string[], status: 'BYPASSED' | 'FORCE_COMPRESS') => {
    try {
      const res = await fetch('/api/videos/override-bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoIds, status }),
      });
      if (!res.ok) throw new Error(`Failed to bulk override: ${res.status}`);
      return await res.json();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error bulk overriding videos';
      console.error(message, err);
      setError(message);
      throw err;
    }
  }, []);

  const enqueueEncoding = useCallback(async () => {
    try {
      const res = await fetch('/api/encode/enqueue', { method: 'POST' });
      if (!res.ok) throw new Error(`Failed to enqueue: ${res.status}`);
      const data = await res.json();
      return data;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error enqueueing videos';
      console.error(message, err);
      setError(message);
    }
  }, []);

  // --- SETTINGS ACTIONS ---
  const updateSettings = useCallback(async (updates: Partial<GlobalSettings>) => {
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      if (!res.ok) throw new Error(`Failed to update settings: ${res.status}`);
      const updated = await res.json();
      setSettings(updated);
      return updated;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error updating settings';
      console.error(message, err);
      setError(message);
      throw err;
    }
  }, []);

  // --- GETTERS ---
  const getProfileById = useCallback((id: string) => {
    return profiles.find(p => p.id === id);
  }, [profiles]);

  const getLibraryById = useCallback((id: string) => {
    return libraries.find(l => l.id === id);
  }, [libraries]);

  const clearError = useCallback(() => setError(null), []);

  return {
    settings,
    // State
    profiles,
    libraries,
    globalStats,
    libraryStats,
    error,
    clearError,
    // Profile actions
    addProfile,
    updateProfile,
    deleteProfile,
    // Library actions
    addLibrary,
    updateLibrary,
    deleteLibrary,
    scanLibrary,
    // Video actions
    setVideoOverride,
    setVideoOverrideBulk,
    enqueueEncoding,
    // Settings actions
    updateSettings,
    // Getters
    getProfileById,
    getLibraryById,
  };
}