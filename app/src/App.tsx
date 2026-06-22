import { useState, useEffect } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { Toaster } from 'sonner';
import { Layout } from '@/components/Layout';
import { Dashboard } from '@/components/pages/Dashboard';
import { Profiles } from '@/components/pages/Profiles';
import { Libraries } from '@/components/pages/Libraries';
import { LibraryDetail } from '@/components/pages/LibraryDetail';
import { SettingsPage } from '@/components/pages/Settings';
import { EncodingMonitor } from '@/components/pages/EncodingMonitor';
import { useAppState } from '@/hooks/useAppState';
import './App.css';

export type Page = 'dashboard' | 'profiles' | 'libraries' | 'library-detail' | 'settings' | 'encoding';

function App() {
  const [currentPage, setCurrentPage] = useState<Page>('dashboard');
  const [selectedLibraryId, setSelectedLibraryId] = useState<string | null>(null);

  const {
    profiles,
    libraries,
    globalStats,
    libraryStats,
    settings,
    error,
    clearError,
    addProfile,
    updateProfile,
    deleteProfile,
    addLibrary,
    updateLibrary,
    deleteLibrary,
    scanLibrary,
    setVideoOverride,
    setVideoOverrideBulk,
    deleteVideo,
    retryVideo,
    restoreVideo,
    enqueueEncoding,
    getLibraryById,
    updateSettings,
  } = useAppState();

  const handleSelectLibrary = (libraryId: string) => {
    setSelectedLibraryId(libraryId);
    setCurrentPage('library-detail');
  };

  const handleBackFromLibrary = () => {
    setSelectedLibraryId(null);
    setCurrentPage('libraries');
  };

  // Redirect to libraries if selected library no longer exists (safe side-effect)
  useEffect(() => {
    if (currentPage === 'library-detail' && selectedLibraryId && !getLibraryById(selectedLibraryId)) {
      setCurrentPage('libraries');
      setSelectedLibraryId(null);
    }
  }, [currentPage, selectedLibraryId, getLibraryById]);

  const renderPage = () => {
    switch (currentPage) {
      case 'dashboard':
        return (
          <Dashboard 
            libraries={libraries} 
            globalStats={globalStats}
            onEnqueue={enqueueEncoding}
            onPageChange={setCurrentPage}
          />
        );
      
      case 'profiles':
        return (
          <Profiles
            profiles={profiles}
            onAdd={addProfile}
            onUpdate={updateProfile}
            onDelete={deleteProfile}
          />
        );
      
      case 'settings':
        return (
          <SettingsPage
            settings={settings}
            onUpdate={updateSettings}
          />
        );
      
      case 'encoding':
        return <EncodingMonitor />;
      
      case 'libraries':
        return (
          <Libraries
            libraries={libraries}
            profiles={profiles}
            libraryStats={libraryStats}
            onAdd={addLibrary}
            onUpdate={updateLibrary}
            onDelete={deleteLibrary}
            onScan={scanLibrary}
            onSelectLibrary={handleSelectLibrary}
          />
        );
      
      case 'library-detail': {
        const library = selectedLibraryId ? getLibraryById(selectedLibraryId) : null;
        if (!library) return null;
        
        return (
          <LibraryDetail
            library={library}
            profiles={profiles}
            onBack={handleBackFromLibrary}
            onScanLibrary={scanLibrary}
            onDeleteLibrary={deleteLibrary}
            onSetOverride={setVideoOverride}
            onSetOverrideBulk={setVideoOverrideBulk}
            onDeleteVideo={deleteVideo}
            onRetryVideo={retryVideo}
            onRestoreVideo={restoreVideo}
          />
        );
      }
      
      default:
        return <Dashboard libraries={libraries} globalStats={globalStats} onEnqueue={enqueueEncoding} onPageChange={setCurrentPage} />;
    }
  };

  return (
    <Layout currentPage={currentPage} onPageChange={setCurrentPage}>
      <Toaster richColors position="top-right" />
      {error && (
        <div className="fixed top-4 right-4 z-50 flex items-center gap-2 bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-lg shadow-lg max-w-md">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span className="text-sm">{error}</span>
          <button
            onClick={clearError}
            className="ml-2 text-red-400 hover:text-red-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {renderPage()}
    </Layout>
  );
}

export default App;