import { useState, useCallback, useEffect, useRef } from 'react';
import { toast } from 'sonner';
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

// Auto-refresh interval in milliseconds
const REFRESH_INTERVAL = 15000; // 15 seconds

export function useAppState() {
  const [profiles, setProfiles] = useState<CompressionProfile[]>([]);
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  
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
  const refreshTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // --- FETCH DATA (Load from database) ---
  const fetchData = useCallback(async (silent = false) => {
    if (!silent) setError(null);
    try {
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
      if (!silent) setError(message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Auto-refresh: poll stats in the background
  useEffect(() => {
    refreshTimerRef.current = setInterval(() => {
      fetchData(true); // silent refresh, don't set error state
    }, REFRESH_INTERVAL);
    return () => {
      if (refreshTimerRef.current) clearInterval(refreshTimerRef.current);
    };
  }, [fetchData]);

  // --- PROFILE ACTIONS ---
  const addProfile = useCallback(async (profile: Omit<CompressionProfile, 'id' | 'createdAt' | 'updatedAt'>) => {
    try {
      const res = await fetch('/api/profiles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profile),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Failed to create profile: ${res.status}`);
      }
      const newProfile = await res.json();
      setProfiles(prev => [...prev, newProfile]);
      toast.success(`Profil "${profile.name}" créé avec succès`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error adding profile';
      console.error(message, err);
      setError(message);
      toast.error(message);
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
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Failed to update profile: ${res.status}`);
      }
      const updatedProfile = await res.json();
      setProfiles(prev => prev.map(p => p.id === id ? updatedProfile : p));
      toast.success('Profil mis à jour');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error updating profile';
      console.error(message, err);
      setError(message);
      toast.error(message);
      throw err;
    }
  }, []);

  const deleteProfile = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/profiles/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`Failed to delete profile: ${res.status}`);
      setProfiles(prev => prev.filter(p => p.id !== id));
      toast.success('Profil supprimé');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error deleting profile';
      console.error(message, err);
      setError(message);
      toast.error(message);
    }
  }, []);

  // --- LIBRARY ACTIONS ---
  const addLibrary = useCallback(async (library: Omit<Library, 'id' | 'videoCount' | 'totalSize' | 'createdAt' | 'updatedAt'>) => {
    try {
      const res = await fetch('/api/libraries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(library),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Failed to create library: ${res.status}`);
      }
      const newLib = await res.json();
      setLibraries(prev => [...prev, newLib]);
      toast.success(`Bibliothèque "${library.name}" créée`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error adding library';
      console.error(message, err);
      setError(message);
      toast.error(message);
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
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Failed to update library: ${res.status}`);
      }
      const updatedLib = await res.json();
      setLibraries(prev => prev.map(l => l.id === id ? updatedLib : l));
      toast.success('Bibliothèque mise à jour');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error updating library';
      console.error(message, err);
      setError(message);
      toast.error(message);
      throw err;
    }
  }, []);

  const deleteLibrary = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/libraries/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`Failed to delete library: ${res.status}`);
      setLibraries(prev => prev.filter(l => l.id !== id));
      toast.success('Bibliothèque supprimée');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error deleting library';
      console.error(message, err);
      setError(message);
      toast.error(message);
    }
  }, []);

  const scanLibrary = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/libraries/${id}/scan`, { method: 'POST' });
      if (!res.ok) throw new Error(`Failed to queue scan: ${res.status}`);
      toast.success('Scan en file d\'attente');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error sending scan command';
      console.error(message, err);
      setError(message);
      toast.error(message);
    }
  }, []);

  const forceScanLibrary = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/libraries/${id}/scan?force=true`, { method: 'POST' });
      if (!res.ok) throw new Error(`Failed to queue scan: ${res.status}`);
      toast.success('Scan forcé en file d\'attente');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error sending scan command';
      console.error(message, err);
      setError(message);
      toast.error(message);
    }
  }, []);

  // --- VIDEO ACTIONS ---
  const setVideoOverride = useCallback(async (videoId: string, status: 'BYPASSED' | 'FORCE_COMPRESS', reason?: string) => {
    try {
      const res = await fetch(`/api/videos/${videoId}/override`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, reason }),
      });
      if (!res.ok) throw new Error(`Failed to override video: ${res.status}`);
      toast.success(status === 'BYPASSED' ? 'Vidéo exclue' : 'Vidéo forcée');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error overriding video';
      console.error(message, err);
      setError(message);
      toast.error(message);
    }
  }, []);

  const setVideoOverrideBulk = useCallback(async (videoIds: string[], status: 'BYPASSED' | 'FORCE_COMPRESS', reason?: string) => {
    try {
      const res = await fetch('/api/videos/override-bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoIds, status, reason }),
      });
      if (!res.ok) throw new Error(`Failed to bulk override: ${res.status}`);
      const data = await res.json();
      toast.success(`${data.updated} vidéo(s) mise(s) à jour`);
      return data;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error bulk overriding videos';
      console.error(message, err);
      setError(message);
      toast.error(message);
      throw err;
    }
  }, []);

  const deleteVideo = useCallback(async (videoId: string) => {
    try {
      const res = await fetch(`/api/videos/${videoId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(`Failed to delete video: ${res.status}`);
      toast.success('Vidéo supprimée');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error deleting video';
      console.error(message, err);
      setError(message);
      toast.error(message);
      throw err;
    }
  }, []);

  const retryVideo = useCallback(async (videoId: string) => {
    try {
      const res = await fetch(`/api/videos/${videoId}/retry`, { method: 'POST' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Failed to retry video: ${res.status}`);
      }
      toast.success('Vidéo remise en file de traitement');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error retrying video';
      console.error(message, err);
      setError(message);
      toast.error(message);
      throw err;
    }
  }, []);

  const restoreVideoAction = useCallback(async (videoId: string) => {
    try {
      const res = await fetch(`/api/videos/${videoId}/restore`, { method: 'POST' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Failed to restore video: ${res.status}`);
      }
      toast.success('Vidéo restaurée depuis la sauvegarde');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error restoring video';
      console.error(message, err);
      setError(message);
      toast.error(message);
      throw err;
    }
  }, []);

  const enqueueEncoding = useCallback(async () => {
    try {
      const res = await fetch('/api/encode/enqueue', { method: 'POST' });
      if (!res.ok) throw new Error(`Failed to enqueue: ${res.status}`);
      const data = await res.json();
      toast.success(`${data.enqueued} vidéo(s) ajoutée(s) à la file d'encodage`);
      return data;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error enqueueing videos';
      console.error(message, err);
      setError(message);
      toast.error(message);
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
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Failed to update settings: ${res.status}`);
      }
      const updated = await res.json();
      setSettings(updated);
      toast.success('Paramètres enregistrés');
      return updated;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error updating settings';
      console.error(message, err);
      setError(message);
      toast.error(message);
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
    isLoading,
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
    forceScanLibrary,
    setVideoOverride,
    setVideoOverrideBulk,
    deleteVideo,
    retryVideo,
    restoreVideo: restoreVideoAction,
    enqueueEncoding,
    // Settings actions
    updateSettings,
    // Getters
    getProfileById,
    getLibraryById,
    // Refresh
    refreshData: () => fetchData(false),
  };
}