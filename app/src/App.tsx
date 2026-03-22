import { useState } from 'react';
import { Layout } from '@/components/Layout';
import { Dashboard } from '@/components/pages/Dashboard';
import { Profiles } from '@/components/pages/Profiles';
import { Libraries } from '@/components/pages/Libraries';
import { LibraryDetail } from '@/components/pages/LibraryDetail';
import { useAppState } from '@/hooks/useAppState';
import './App.css';

type Page = 'dashboard' | 'profiles' | 'libraries' | 'library-detail';

function App() {
  const [currentPage, setCurrentPage] = useState<Page>('dashboard');
  const [selectedLibraryId, setSelectedLibraryId] = useState<string | null>(null);

  const {
    profiles,
    libraries,
    videos,
    addProfile,
    updateProfile,
    deleteProfile,
    addLibrary,
    updateLibrary,
    deleteLibrary,
    scanLibrary,
    setVideoBypass,
    compressVideo,
    getVideosByLibrary,
    getLibraryById,
  } = useAppState();

  const handleSelectLibrary = (libraryId: string) => {
    setSelectedLibraryId(libraryId);
    setCurrentPage('library-detail');
  };

  const handleBackFromLibrary = () => {
    setSelectedLibraryId(null);
    setCurrentPage('libraries');
  };

  const renderPage = () => {
    switch (currentPage) {
      case 'dashboard':
        return (
          <Dashboard 
            videos={videos} 
            libraries={libraries} 
            profiles={profiles}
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
      
      case 'libraries':
        return (
          <Libraries
            libraries={libraries}
            profiles={profiles}
            videos={videos}
            onAdd={addLibrary}
            onUpdate={updateLibrary}
            onDelete={deleteLibrary}
            onScan={scanLibrary}
            onSelectLibrary={handleSelectLibrary}
          />
        );
      
      case 'library-detail':
        const library = selectedLibraryId ? getLibraryById(selectedLibraryId) : null;
        const libraryVideos = selectedLibraryId ? getVideosByLibrary(selectedLibraryId) : [];
        
        if (!library) {
          setCurrentPage('libraries');
          return null;
        }
        
        return (
          <LibraryDetail
            library={library}
            videos={libraryVideos}
            profiles={profiles}
            onBack={handleBackFromLibrary}
            onSetBypass={setVideoBypass}
            onCompress={compressVideo}
          />
        );
      
      default:
        return <Dashboard videos={videos} libraries={libraries} profiles={profiles} onPageChange={setCurrentPage} />;
    }
  };

  return (
    <Layout currentPage={currentPage} onPageChange={setCurrentPage}>
      {renderPage()}
    </Layout>
  );
}

export default App;
