import { 
  Film, 
  FolderOpen, 
  Minimize2, 
  Clock, 
  HardDrive,
  TrendingDown,
  CheckCircle,
  Loader2
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import type { Video, Library, CompressionProfile } from '@/types';

interface DashboardProps {
  videos: Video[];
  libraries: Library[];
  profiles: CompressionProfile[];
  onPageChange: (page: 'dashboard' | 'profiles' | 'libraries') => void;
}

export function Dashboard({ videos, libraries, profiles: _profiles, onPageChange }: DashboardProps) {
  // Statistiques
  const totalVideos = videos.length;
  const pendingVideos = videos.filter(v => v.status === 'pending' && v.needsCompression).length;
  const compressedVideos = videos.filter(v => v.status === 'compressed').length;
  const bypassedVideos = videos.filter(v => v.status === 'bypassed').length;
  const compressingVideos = videos.filter(v => v.status === 'compressing').length;
  
  const totalOriginalSize = videos.reduce((acc, v) => acc + v.originalSize, 0);
  const totalCompressedSize = videos.reduce((acc, v) => acc + (v.compressedSize || v.originalSize), 0);
  const spaceSaved = totalOriginalSize - totalCompressedSize;
  const spaceSavedPercent = totalOriginalSize > 0 ? (spaceSaved / totalOriginalSize) * 100 : 0;

  const formatSize = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  return (
    <div className="space-y-6">
      {/* Stats Overview */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-slate-900 border-slate-800">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-slate-400 flex items-center gap-2">
              <Film className="w-4 h-4" />
              Total Vidéos
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-white">{totalVideos}</div>
            <p className="text-xs text-slate-500 mt-1">dans {libraries.length} libraries</p>
          </CardContent>
        </Card>

        <Card className="bg-slate-900 border-slate-800">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-slate-400 flex items-center gap-2">
              <Clock className="w-4 h-4" />
              En attente
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-amber-400">{pendingVideos}</div>
            <p className="text-xs text-slate-500 mt-1">à compresser</p>
          </CardContent>
        </Card>

        <Card className="bg-slate-900 border-slate-800">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-slate-400 flex items-center gap-2">
              <CheckCircle className="w-4 h-4" />
              Compressées
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-green-400">{compressedVideos}</div>
            <p className="text-xs text-slate-500 mt-1">avec succès</p>
          </CardContent>
        </Card>

        <Card className="bg-slate-900 border-slate-800">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-slate-400 flex items-center gap-2">
              <TrendingDown className="w-4 h-4" />
              Espace gagné
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-blue-400">{formatSize(spaceSaved)}</div>
            <p className="text-xs text-slate-500 mt-1">{spaceSavedPercent.toFixed(1)}% d'économie</p>
          </CardContent>
        </Card>
      </div>

      {/* Status Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Compression Status */}
        <Card className="bg-slate-900 border-slate-800 lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-white flex items-center gap-2">
              <Minimize2 className="w-5 h-5 text-blue-400" />
              Statut de compression
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {/* En cours */}
              {compressingVideos > 0 && (
                <div className="bg-blue-500/10 border border-blue-500/20 rounded-lg p-4">
                  <div className="flex items-center gap-3 mb-2">
                    <Loader2 className="w-5 h-5 text-blue-400 animate-spin" />
                    <span className="text-blue-400 font-medium">Compression en cours</span>
                    <span className="text-slate-400 text-sm">{compressingVideos} fichier(s)</span>
                  </div>
                  <Progress value={45} className="h-2" />
                </div>
              )}

              {/* Stats détaillées */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="bg-slate-800/50 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-amber-400">{pendingVideos}</div>
                  <div className="text-xs text-slate-400">En attente</div>
                </div>
                <div className="bg-slate-800/50 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-blue-400">{compressingVideos}</div>
                  <div className="text-xs text-slate-400">En cours</div>
                </div>
                <div className="bg-slate-800/50 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-green-400">{compressedVideos}</div>
                  <div className="text-xs text-slate-400">Terminées</div>
                </div>
                <div className="bg-slate-800/50 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-slate-400">{bypassedVideos}</div>
                  <div className="text-xs text-slate-400">Bypassées</div>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Quick Actions */}
        <Card className="bg-slate-900 border-slate-800">
          <CardHeader>
            <CardTitle className="text-white">Actions rapides</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button 
              className="w-full justify-start gap-2" 
              variant="outline"
              onClick={() => onPageChange('libraries')}
            >
              <FolderOpen className="w-4 h-4" />
              Gérer les libraries
            </Button>
            <Button 
              className="w-full justify-start gap-2" 
              variant="outline"
              onClick={() => onPageChange('profiles')}
            >
              <Minimize2 className="w-4 h-4" />
              Configurer les profils
            </Button>
            <Button className="w-full justify-start gap-2" variant="default">
              <HardDrive className="w-4 h-4" />
              Lancer la compression
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Libraries Overview */}
      <Card className="bg-slate-900 border-slate-800">
        <CardHeader>
          <CardTitle className="text-white flex items-center gap-2">
            <FolderOpen className="w-5 h-5 text-purple-400" />
            Aperçu des libraries
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {libraries.map(lib => {
              const libVideos = videos.filter(v => v.libraryId === lib.id);
              const libPending = libVideos.filter(v => v.status === 'pending' && v.needsCompression).length;
              return (
                <div 
                  key={lib.id} 
                  className="bg-slate-800/50 rounded-lg p-4 cursor-pointer hover:bg-slate-800 transition-colors"
                  onClick={() => onPageChange('libraries')}
                >
                  <div className="flex items-start justify-between mb-2">
                    <h3 className="font-medium text-white">{lib.name}</h3>
                    {libPending > 0 && (
                      <span className="bg-amber-500/20 text-amber-400 text-xs px-2 py-0.5 rounded-full">
                        {libPending}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 mb-3 line-clamp-1">{lib.path}</p>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-500">{libVideos.length} vidéos</span>
                    <span className="text-slate-500">{formatSize(lib.totalSize * 1024 * 1024)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
