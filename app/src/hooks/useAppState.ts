import { useState, useCallback, useEffect, useRef } from 'react';
import { toast } from '@/lib/toast';
import { api, getErrorMessage } from '@/lib/api';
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
    NO_PROFILE: 0,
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
      const [librariesData, statsData, libraryStatsData, profilesData] = await Promise.all([
        api.get<Library[]>('/api/libraries'),
        api.get<GlobalStats>('/api/stats'),
        api.get<Record<string, LibraryStats>>('/api/libraries/stats'),
        api.get<CompressionProfile[]>('/api/profiles'),
      ]);
      setLibraries(librariesData);
      setGlobalStats(statsData);
      setLibraryStats(libraryStatsData);
      setProfiles(profilesData);
      try {
        setSettings(await api.get<GlobalSettings>('/api/settings'));
      } catch {
        setSettings(null);
      }
    } catch (err) {
      const message = getErrorMessage(err, 'Error loading initial data');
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
      const newProfile = await api.post<CompressionProfile>('/api/profiles', { body: profile });
      setProfiles(prev => [...prev, newProfile]);
      toast.success(`Profil "${profile.name}" créé avec succès`);
    } catch (err) {
      const message = getErrorMessage(err, 'Error adding profile');
      console.error(message, err);
      setError(message);
      toast.error(message);
      throw err;
    }
  }, []);

  const updateProfile = useCallback(async (id: string, updates: Partial<CompressionProfile>) => {
    try {
      const updatedProfile = await api.put<CompressionProfile>(`/api/profiles/${id}`, { body: updates });
      setProfiles(prev => prev.map(p => p.id === id ? updatedProfile : p));
      toast.success('Profil mis à jour');
    } catch (err) {
      const message = getErrorMessage(err, 'Error updating profile');
      console.error(message, err);
      setError(message);
      toast.error(message);
      throw err;
    }
  }, []);

  const deleteProfile = useCallback(async (id: string) => {
    try {
      await api.delete(`/api/profiles/${id}`);
      setProfiles(prev => prev.filter(p => p.id !== id));
      toast.success('Profil supprimé');
    } catch (err) {
      const message = getErrorMessage(err, 'Error deleting profile');
      console.error(message, err);
      setError(message);
      toast.error(message);
    }
  }, []);

  // --- LIBRARY ACTIONS ---
  const addLibrary = useCallback(async (library: Omit<Library, 'id' | 'videoCount' | 'totalSize' | 'createdAt' | 'updatedAt'>) => {
    try {
      const newLib = await api.post<Library>('/api/libraries', { body: library });
      setLibraries(prev => [...prev, newLib]);
      toast.success(`Bibliothèque "${library.name}" créée`);
    } catch (err) {
      const message = getErrorMessage(err, 'Error adding library');
      console.error(message, err);
      setError(message);
      toast.error(message);
      throw err;
    }
  }, []);

  const updateLibrary = useCallback(async (id: string, updates: Partial<Library>) => {
    try {
      const updatedLib = await api.put<Library>(`/api/libraries/${id}`, { body: updates });
      setLibraries(prev => prev.map(l => l.id === id ? updatedLib : l));
      toast.success('Bibliothèque mise à jour');
    } catch (err) {
      const message = getErrorMessage(err, 'Error updating library');
      console.error(message, err);
      setError(message);
      toast.error(message);
      throw err;
    }
  }, []);

  const deleteLibrary = useCallback(async (id: string) => {
    try {
      await api.delete(`/api/libraries/${id}`);
      setLibraries(prev => prev.filter(l => l.id !== id));
      toast.success('Bibliothèque supprimée');
    } catch (err) {
      const message = getErrorMessage(err, 'Error deleting library');
      console.error(message, err);
      setError(message);
      toast.error(message);
    }
  }, []);

  const scanLibrary = useCallback(async (id: string) => {
    try {
      await api.post(`/api/libraries/${id}/scan`);
      toast.success('Scan en file d\'attente');
    } catch (err) {
      const message = getErrorMessage(err, 'Error sending scan command');
      console.error(message, err);
      setError(message);
      toast.error(message);
    }
  }, []);

  const forceScanLibrary = useCallback(async (id: string) => {
    try {
      await api.post(`/api/libraries/${id}/scan?force=true`);
      toast.success('Scan forcé en file d\'attente');
    } catch (err) {
      const message = getErrorMessage(err, 'Error sending scan command');
      console.error(message, err);
      setError(message);
      toast.error(message);
    }
  }, []);

  // --- VIDEO ACTIONS ---
  const setVideoOverride = useCallback(async (videoId: string, status: 'BYPASSED' | 'FORCE_COMPRESS', reason?: string) => {
    try {
      await api.post(`/api/videos/${videoId}/override`, { body: { status, reason } });
      toast.success(status === 'BYPASSED' ? 'Vidéo exclue' : 'Vidéo forcée');
    } catch (err) {
      const message = getErrorMessage(err, 'Error overriding video');
      console.error(message, err);
      setError(message);
      toast.error(message);
    }
  }, []);

  const setVideoOverrideBulk = useCallback(async (videoIds: string[], status: 'BYPASSED' | 'FORCE_COMPRESS', reason?: string) => {
    try {
      const data = await api.post<{ updated: number }>('/api/videos/override-bulk', {
        body: { videoIds, status, reason },
      });
      toast.success(`${data.updated} vidéo(s) mise(s) à jour`);
      return data;
    } catch (err) {
      const message = getErrorMessage(err, 'Error bulk overriding videos');
      console.error(message, err);
      setError(message);
      toast.error(message);
      throw err;
    }
  }, []);

  const deleteVideo = useCallback(async (videoId: string) => {
    try {
      await api.delete(`/api/videos/${videoId}`);
      toast.success('Vidéo supprimée');
    } catch (err) {
      const message = getErrorMessage(err, 'Error deleting video');
      console.error(message, err);
      setError(message);
      toast.error(message);
      throw err;
    }
  }, []);

  const retryVideo = useCallback(async (videoId: string) => {
    try {
      await api.post(`/api/videos/${videoId}/retry`);
      toast.success('Vidéo remise en file de traitement');
    } catch (err) {
      const message = getErrorMessage(err, 'Error retrying video');
      console.error(message, err);
      setError(message);
      toast.error(message);
      throw err;
    }
  }, []);

  const restoreVideoAction = useCallback(async (videoId: string) => {
    try {
      await api.post(`/api/videos/${videoId}/restore`);
      toast.success('Vidéo restaurée depuis la sauvegarde');
    } catch (err) {
      const message = getErrorMessage(err, 'Error restoring video');
      console.error(message, err);
      setError(message);
      toast.error(message);
      throw err;
    }
  }, []);

  const enqueueEncoding = useCallback(async () => {
    try {
      const data = await api.post<{ enqueued: number }>('/api/encode/enqueue');
      toast.success(`${data.enqueued} vidéo(s) ajoutée(s) à la file d'encodage`);
      return data;
    } catch (err) {
      const message = getErrorMessage(err, 'Error enqueueing videos');
      console.error(message, err);
      setError(message);
      toast.error(message);
    }
  }, []);

  // --- SETTINGS ACTIONS ---
  const updateSettings = useCallback(async (updates: Partial<GlobalSettings>) => {
    try {
      const updated = await api.put<GlobalSettings>('/api/settings', { body: updates });
      setSettings(updated);
      toast.success('Paramètres enregistrés');
      return updated;
    } catch (err) {
      const message = getErrorMessage(err, 'Error updating settings');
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
