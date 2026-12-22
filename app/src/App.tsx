import { BrowserRouter, Routes, Route, Navigate, useNavigate, useParams } from 'react-router-dom';
import { Layout } from '@/components/Layout';
import { Dashboard } from '@/components/pages/Dashboard';
import { Profiles } from '@/components/pages/Profiles';
import { Libraries } from '@/components/pages/Libraries';
import { LibraryDetail } from '@/components/pages/LibraryDetail';
import { SettingsPage } from '@/components/pages/Settings';
import { EncodingMonitor } from '@/components/pages/EncodingMonitor';
import { ToCompress } from '@/components/pages/ToCompress';
import { CompressionHistory } from '@/components/pages/CompressionHistory';
import { ErrorHistory } from '@/components/pages/ErrorHistory';
import { GlobalSearch } from '@/components/pages/GlobalSearch';
import { Problems } from '@/components/pages/Problems';
import { useAppState } from '@/hooks/useAppState';
import type { CompressionProfile, Library } from '@/types';
import './App.css';

export type Page = 'dashboard' | 'profiles' | 'libraries' | 'library-detail' | 'settings' | 'encoding' | 'to-compress' | 'history' | 'errors';

interface LibraryDetailRouteProps {
  getLibraryById: (id: string) => Library | undefined;
  profiles: CompressionProfile[];
  scanLibrary: (id: string) => void;
  forceScanLibrary: (id: string) => void;
  deleteLibrary: (id: string) => Promise<void>;
  setVideoOverride: (videoId: string, status: 'BYPASSED' | 'FORCE_COMPRESS', reason?: string) => Promise<void>;
  setVideoOverrideBulk: (videoIds: string[], status: 'BYPASSED' | 'FORCE_COMPRESS', reason?: string) => Promise<any>;
  deleteVideo: (videoId: string) => Promise<void>;
  retryVideo: (videoId: string) => Promise<void>;
  restoreVideo: (videoId: string) => Promise<void>;
}

/** Wrapper for LibraryDetail that extracts the :id param from the URL */
function LibraryDetailRoute({ getLibraryById, profiles, scanLibrary, forceScanLibrary, deleteLibrary, setVideoOverride, setVideoOverrideBulk, deleteVideo, retryVideo, restoreVideo }: LibraryDetailRouteProps) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const library = id ? getLibraryById(id) : null;

  if (!library) {
    return <Navigate to="/libraries" replace />;
  }

  return (
    <LibraryDetail
      library={library}
      profiles={profiles}
      onBack={() => navigate('/libraries')}
      onScanLibrary={scanLibrary}
      onForceScanLibrary={forceScanLibrary}
      onDeleteLibrary={deleteLibrary}
      onSetOverride={setVideoOverride}
      onSetOverrideBulk={setVideoOverrideBulk}
      onDeleteVideo={deleteVideo}
      onRetryVideo={retryVideo}
      onRestoreVideo={restoreVideo}
    />
  );
}

function AppRoutes() {
  const navigate = useNavigate();
  const {
    profiles,
    libraries,
    globalStats,
    libraryStats,
    settings,
    isLoading,
    addProfile,
    updateProfile,
    deleteProfile,
    addLibrary,
    updateLibrary,
    deleteLibrary,
    scanLibrary,
    forceScanLibrary,
    setVideoOverride,
    setVideoOverrideBulk,
    deleteVideo,
    retryVideo,
    restoreVideo,
    enqueueEncoding,
    updateSettings,
    getLibraryById,
  } = useAppState();

  const handleSelectLibrary = (libraryId: string) => {
    navigate(`/libraries/${libraryId}`);
  };

  const onPageChange = (page: Page) => {
    const routeMap: Record<Page, string> = {
      'dashboard': '/',
      'libraries': '/libraries',
      'library-detail': '/libraries',
      'profiles': '/profiles',
      'settings': '/settings',
      'encoding': '/encoding',
      'to-compress': '/queue',
      'history': '/history',
      'errors': '/errors',
    };
    navigate(routeMap[page]);
  };

  return (
    <Layout>
      <Routes>
        <Route 
          path="/" 
          element={
            <Dashboard 
              libraries={libraries} 
              globalStats={globalStats}
              isLoading={isLoading}
              onEnqueue={enqueueEncoding}
              onPageChange={onPageChange}
              onSelectLibrary={handleSelectLibrary}
            />
          } 
        />
        <Route 
          path="/profiles" 
          element={
            <Profiles
              profiles={profiles}
              onAdd={addProfile}
              onUpdate={updateProfile}
              onDelete={deleteProfile}
            />
          } 
        />
        <Route 
          path="/settings" 
          element={
            <SettingsPage
              settings={settings}
              onUpdate={updateSettings}
            />
          } 
        />
        <Route path="/encoding" element={<EncodingMonitor />} />
        <Route path="/queue" element={<ToCompress />} />
        <Route path="/history" element={<CompressionHistory />} />
        <Route path="/errors" element={<ErrorHistory />} />
        <Route path="/search" element={<GlobalSearch />} />
        <Route path="/problems" element={<Problems />} />
        <Route 
          path="/libraries" 
          element={
            <Libraries
              libraries={libraries}
              profiles={profiles}
              libraryStats={libraryStats}
              onAdd={addLibrary}
              onUpdate={updateLibrary}
              onDelete={deleteLibrary}
              onScan={scanLibrary}
              onForceScan={forceScanLibrary}
              onSelectLibrary={handleSelectLibrary}
            />
          } 
        />
        <Route 
          path="/libraries/:id" 
          element={
            <LibraryDetailRoute
              getLibraryById={getLibraryById}
              profiles={profiles}
              scanLibrary={scanLibrary}
              forceScanLibrary={forceScanLibrary}
              deleteLibrary={deleteLibrary}
              setVideoOverride={setVideoOverride}
              setVideoOverrideBulk={setVideoOverrideBulk}
              deleteVideo={deleteVideo}
              retryVideo={retryVideo}
              restoreVideo={restoreVideo}
            />
          } 
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}

export default App;