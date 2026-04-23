import type { Page } from '@/App';
import { 
  Film, 
  FolderOpen, 
  Minimize2, 
  Clock, 
  HardDrive,
  TrendingDown,
  CheckCircle,
  Loader2,
  Activity,
  XCircle
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import type { Library, GlobalStats } from '@/types';
import { formatSize } from '@/lib/utils';

interface DashboardProps {
  libraries: Library[];
  globalStats: GlobalStats;
  onEnqueue: () => Promise<any>;
  onPageChange: (page: Page) => void;
}

export function Dashboard({ libraries, globalStats, onEnqueue, onPageChange }: DashboardProps) {
  const totalVideos = globalStats.total;
  const totalOriginalSize = globalStats.totalOriginalSize;
  
  // Stats from backend
  const pendingVideos = globalStats.UNTESTED + globalStats.SHOULD_COMPRESS + globalStats.FORCE_COMPRESS;
  const compressedVideos = globalStats.SIZE_OK;
  const bypassedVideos = globalStats.BYPASSED;
  const compressingVideos = globalStats.COMPRESSING;
  const errorVideos = globalStats.ERROR;
  
  // Space saved from compressed videos
  const spaceSaved = globalStats.totalSpaceSaved;
  const spaceSavedPercent = totalOriginalSize > 0 ? (spaceSaved / totalOriginalSize) * 100 : 0;
  const compressedSize = globalStats.totalCompressedSize;

  return (
    <div className="space-y-6">
      {/* Key Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-slate-900 border-slate-800">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-slate-400 flex items-center gap-2">
              <Film className="w-4 h-4" />
              Total vidéos
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-white">{totalVideos.toLocaleString('fr-FR')}</div>
            <p className="text-xs text-slate-500 mt-1">{formatSize(totalOriginalSize)} au total</p>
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
            <p className="text-xs text-slate-500 mt-1">à traiter</p>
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
            <p className="text-xs text-slate-500 mt-1">{formatSize(compressedSize)} après compression</p>
          </CardContent>
        </Card>

        <Card className="bg-slate-900 border-slate-800">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-slate-400 flex items-center gap-2">
              <TrendingDown className="w-4 h-4" />
              Espace économisé
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-blue-400">{formatSize(spaceSaved)}</div>
            <p className="text-xs text-slate-500 mt-1">{spaceSavedPercent.toFixed(1)}% de réduction</p>
          </CardContent>
        </Card>
      </div>

      {/* Status Details + Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Status Breakdown */}
        <Card className="bg-slate-900 border-slate-800 lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-white flex items-center gap-2">
              <Minimize2 className="w-5 h-5 text-blue-400" />
              État du traitement
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {/* In progress */}
              {compressingVideos > 0 && (
                <div className="bg-blue-500/10 border border-blue-500/20 rounded-lg p-4">
                  <div className="flex items-center gap-3">
                    <Loader2 className="w-5 h-5 text-blue-400 animate-spin" />
                    <span className="text-blue-400 font-medium">Encodage en cours</span>
                    <span className="text-slate-400 text-sm">{compressingVideos} fichier(s)</span>
                  </div>
                </div>
              )}

              {errorVideos > 0 && (
                <div className="bg-red-500/10 border border-red-500/20 rounded-lg p-4">
                  <div className="flex items-center gap-3">
                    <XCircle className="w-5 h-5 text-red-400" />
                    <span className="text-red-400 font-medium">{errorVideos} erreur(s)</span>
                  </div>
                </div>
              )}

              {/* Status grid */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                <div className="bg-slate-800/50 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-slate-400">{globalStats.UNTESTED}</div>
                  <div className="text-xs text-slate-500">Non scanné</div>
                </div>
                <div className="bg-slate-800/50 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-amber-400">{globalStats.SHOULD_COMPRESS + globalStats.FORCE_COMPRESS}</div>
                  <div className="text-xs text-slate-500">À compresser</div>
                </div>
                <div className="bg-slate-800/50 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-blue-400">{compressingVideos}</div>
                  <div className="text-xs text-slate-500">En cours</div>
                </div>
                <div className="bg-slate-800/50 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-green-400">{compressedVideos}</div>
                  <div className="text-xs text-slate-500">Terminées</div>
                </div>
                <div className="bg-slate-800/50 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-slate-500">{bypassedVideos}</div>
                  <div className="text-xs text-slate-500">Exclues</div>
                </div>
              </div>

              {/* Space saved bar */}
              {totalOriginalSize > 0 && (
                <div className="mt-4">
                  <div className="flex justify-between text-sm text-slate-400 mb-1">
                    <span>Espace économisé</span>
                    <span>{formatSize(spaceSaved)} sur {formatSize(totalOriginalSize)} ({spaceSavedPercent.toFixed(1)}%)</span>
                  </div>
                  <div className="w-full h-3 bg-slate-800 rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-gradient-to-r from-blue-500 to-green-500 rounded-full transition-all"
                      style={{ width: `${Math.min(spaceSavedPercent, 100)}%` }}
                    />
                  </div>
                </div>
              )}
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
              variant="default"
              onClick={onEnqueue}
            >
              <HardDrive className="w-4 h-4" />
              Lancer la compression
            </Button>
            <Button 
              className="w-full justify-start gap-2" 
              variant="outline"
              onClick={() => onPageChange('encoding')}
            >
              <Activity className="w-4 h-4" />
              Suivi encodage
            </Button>
            <Button 
              className="w-full justify-start gap-2" 
              variant="outline"
              onClick={() => onPageChange('libraries')}
            >
              <FolderOpen className="w-4 h-4" />
              Gérer les bibliothèques
            </Button>
            <Button 
              className="w-full justify-start gap-2" 
              variant="outline"
              onClick={() => onPageChange('profiles')}
            >
              <Minimize2 className="w-4 h-4" />
              Configurer les profils
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Libraries Overview */}
      <Card className="bg-slate-900 border-slate-800">
        <CardHeader>
          <CardTitle className="text-white flex items-center gap-2">
            <FolderOpen className="w-5 h-5 text-purple-400" />
            Bibliothèques
          </CardTitle>
        </CardHeader>
        <CardContent>
          {libraries.length === 0 ? (
            <div className="text-center py-8">
              <FolderOpen className="w-12 h-12 text-slate-600 mx-auto mb-4" />
              <h3 className="text-lg font-medium text-slate-300 mb-2">Aucune bibliothèque</h3>
              <p className="text-sm text-slate-500">Ajoutez une bibliothèque pour commencer.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {libraries.map(lib => (
                <div 
                  key={lib.id} 
                  className="bg-slate-800/50 rounded-lg p-4 cursor-pointer hover:bg-slate-800 transition-colors"
                  onClick={() => onPageChange('libraries')}
                >
                  <div className="flex items-start justify-between mb-2">
                    <h3 className="font-medium text-white">{lib.name}</h3>
                  </div>
                  <p className="text-xs text-slate-400 mb-3 line-clamp-1">{lib.path}</p>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-500">{lib.videoCount || 0} vidéos</span>
                    <span className="text-slate-500">{formatSize(lib.totalSize)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}