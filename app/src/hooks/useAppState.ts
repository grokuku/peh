import { useState, useCallback, useEffect } from 'react';
import type { 
  CompressionProfile, 
  Library, 
  Video, 
  CompressionJob
} from '@/types';

// On garde temporairement les profils mockés en mémoire pour ne pas casser 
// l'interface de la page Profils en attendant de la connecter à la BDD.
const mockProfiles: CompressionProfile[] =[
  {
    id: '1',
    name: 'Films HD légers',
    description: 'Compression pour films 1080p de moins de 2h',
    maxDuration: 7200,
    minResolution: 720,
    maxResolution: 1080,
    minSize: 2000,
    targetResolution: 720,
    targetBitrate: 2000,
    targetCodec: 'h265',
    crf: 23,
    preset: 'medium',
    audioBitrate: 128,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: '2',
    name: 'Séries TV',
    description: 'Compression optimisée pour épisodes de série',
    maxDuration: 3600,
    minResolution: 480,
    maxResolution: 1080,
    minSize: 500,
    targetResolution: 720,
    targetBitrate: 1500,
    targetCodec: 'h265',
    crf: 24,
    preset: 'fast',
    audioBitrate: 96,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: '3',
    name: '4K Ultra',
    description: 'Compression pour fichiers 4K très volumineux',
    minResolution: 1440,
    minSize: 5000,
    targetResolution: 1080,
    targetBitrate: 4000,
    targetCodec: 'h265',
    crf: 22,
    preset: 'slow',
    audioBitrate: 192,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
];

export function useAppState() {
  const [profiles, setProfiles] = useState<CompressionProfile[]>(mockProfiles);
  const [libraries, setLibraries] = useState<Library[]>([]);
  const[videos, setVideos] = useState<Video[]>([]);
  const [jobs, _setJobs] = useState<CompressionJob[]>([]);

  // --- FETCH DATA (Chargement depuis la BDD) ---
  const fetchData = useCallback(async () => {
    try {
      const [libsRes, vidsRes] = await Promise.all([
        fetch('/api/libraries'),
        fetch('/api/videos')
      ]);
      if (libsRes.ok) setLibraries(await libsRes.json());
      if (vidsRes.ok) setVideos(await vidsRes.json());
    } catch (err) {
      console.error('Erreur lors du chargement des données initiales', err);
    }
  },[]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // --- ACTIONS PROFILS (Restent locales pour le moment) ---
  const addProfile = useCallback((profile: Omit<CompressionProfile, 'id' | 'createdAt' | 'updatedAt'>) => {
    const newProfile: CompressionProfile = {
      ...profile,
      id: Date.now().toString(),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    setProfiles(prev => [...prev, newProfile]);
  },[]);

  const updateProfile = useCallback((id: string, updates: Partial<CompressionProfile>) => {
    setProfiles(prev => prev.map(p => 
      p.id === id ? { ...p, ...updates, updatedAt: new Date() } : p
    ));
  },[]);

  const deleteProfile = useCallback((id: string) => {
    setProfiles(prev => prev.filter(p => p.id !== id));
  },[]);

  // --- ACTIONS LIBRARIES (Connectées à la BDD) ---
  const addLibrary = useCallback(async (library: Omit<Library, 'id' | 'videoCount' | 'totalSize' | 'createdAt' | 'updatedAt'>) => {
    try {
      const res = await fetch('/api/libraries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(library),
      });
      if (res.ok) {
        const newLib = await res.json();
        setLibraries(prev => [...prev, newLib]);
      }
    } catch (err) {
      console.error('Erreur lors de l\'ajout de la library', err);
    }
  },[]);

  const updateLibrary = useCallback(async (id: string, updates: Partial<Library>) => {
    try {
      const res = await fetch(`/api/libraries/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      if (res.ok) {
        const updatedLib = await res.json();
        setLibraries(prev => prev.map(l => l.id === id ? updatedLib : l));
      }
    } catch (err) {
      console.error('Erreur lors de la mise à jour de la library', err);
    }
  },[]);

  const deleteLibrary = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/libraries/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setLibraries(prev => prev.filter(l => l.id !== id));
        setVideos(prev => prev.filter(v => v.libraryId !== id));
      }
    } catch (err) {
      console.error('Erreur lors de la suppression de la library', err);
    }
  },[]);

  const scanLibrary = useCallback(async (id: string) => {
    try {
      await fetch(`/api/libraries/${id}/scan`, { method: 'POST' });
      // Optionnel : Recharger les données après 3 secondes pour afficher les nouvelles vidéos trouvées
      setTimeout(() => {
        fetchData();
      }, 3000);
    } catch (err) {
      console.error('Erreur lors de l\'envoi de la commande de scan', err);
    }
  }, [fetchData]);

  // --- ACTIONS VIDEOS (Restent locales temporairement) ---
  const setVideoBypass = useCallback((videoIds: string[], bypass: boolean, reason?: string) => {
    setVideos(prev => prev.map(v => {
      if (!videoIds.includes(v.id)) return v;
      return {
        ...v,
        status: bypass ? 'bypassed' : 'pending',
        needsCompression: !bypass,
        bypassReason: bypass ? reason : undefined,
        updatedAt: new Date(),
      };
    }));
  },[]);

  const compressVideo = useCallback((videoId: string) => {
    setVideos(prev => prev.map(v => 
      v.id === videoId ? { ...v, status: 'compressing', updatedAt: new Date() } : v
    ));
  },[]);

  // --- GETTERS ---
  const getVideosByLibrary = useCallback((libraryId: string) => {
    return videos.filter(v => v.libraryId === libraryId);
  }, [videos]);

  const getProfileById = useCallback((id: string) => {
    return profiles.find(p => p.id === id);
  }, [profiles]);

  const getLibraryById = useCallback((id: string) => {
    return libraries.find(l => l.id === id);
  }, [libraries]);

  return {
    // State
    profiles,
    libraries,
    videos,
    jobs,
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
    setVideoBypass,
    compressVideo,
    // Getters
    getVideosByLibrary,
    getProfileById,
    getLibraryById,
  };
}