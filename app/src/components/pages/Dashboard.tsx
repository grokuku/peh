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
} from '@/components/icons';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { StatusDonut, LibraryBars } from '@/components/Charts';
import { confirmAction } from '@/lib/modal';
import type { Library, GlobalStats } from '@/types';
import { formatSize } from '@/lib/utils';

interface DashboardProps {
  libraries: Library[];
  globalStats: GlobalStats;
  isLoading?: boolean;
  onEnqueue: () => Promise<any>;
  onPageChange: (page: Page) => void;
  onSelectLibrary: (libraryId: string) => void;
}

export function Dashboard({ libraries, globalStats, isLoading, onEnqueue, onPageChange, onSelectLibrary }: DashboardProps) {
  const totalVideos = globalStats.total;
  const totalOriginalSize = globalStats.totalOriginalSize;
  
  // Stats from backend
  const pendingVideos = globalStats.UNTESTED + globalStats.SHOULD_COMPRESS + globalStats.FORCE_COMPRESS;
  const compressedVideos = globalStats.SIZE_OK;
  const noProfileVideos = globalStats.NO_PROFILE ?? 0;
  const bypassedVideos = globalStats.BYPASSED;
  const compressingVideos = globalStats.COMPRESSING;
  const errorVideos = globalStats.ERROR;
  const spaceSaved = globalStats.totalSpaceSaved;
  const spaceSavedPercent = totalOriginalSize > 0 ? (spaceSaved / totalOriginalSize) * 100 : 0;
  const compressedSize = globalStats.totalCompressedSize;

  const handleEnqueueClick = async () => {
    const ok = await confirmAction({
      title: 'Lancer la compression',
      description: `${pendingVideos} vidéo(s) en attente seront ajoutées à la file d'encodage. Voulez-vous continuer ?`,
      confirmLabel: 'Lancer',
    });
    if (ok) await onEnqueue();
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map(i => (
            <Card key={i} className="bg-app-surface border-app-border">
              <CardHeader className="pb-2">
                <Skeleton className="h-4 w-32 bg-muted" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-9 w-20 bg-muted" />
                <Skeleton className="h-3 w-16 bg-muted mt-2" />
              </CardContent>
            </Card>
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="bg-app-surface border-app-border lg:col-span-2">
            <CardHeader>
              <Skeleton className="h-6 w-48 bg-muted" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-32 w-full bg-muted" />
            </CardContent>
          </Card>
          <Card className="bg-app-surface border-app-border">
            <CardHeader>
              <Skeleton className="h-6 w-32 bg-muted" />
            </CardHeader>
            <CardContent className="space-y-3">
              <Skeleton className="h-10 w-full bg-muted" />
              <Skeleton className="h-10 w-full bg-muted" />
              <Skeleton className="h-10 w-full bg-muted" />
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Key Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-app-surface border-app-border">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-app-text-muted flex items-center gap-2">
              <Film className="w-4 h-4" />
              Total vidéos
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-app-text">{totalVideos.toLocaleString('fr-FR')}</div>
            <p className="text-xs text-app-text-muted/80 mt-1">{formatSize(totalOriginalSize)} au total</p>
          </CardContent>
        </Card>

        <Card className="bg-app-surface border-app-border">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-app-text-muted flex items-center gap-2">
              <Clock className="w-4 h-4" />
              En attente
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-app-warning">{pendingVideos}</div>
            <p className="text-xs text-app-text-muted/80 mt-1">à traiter</p>
          </CardContent>
        </Card>

        <Card className="bg-app-surface border-app-border">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-app-text-muted flex items-center gap-2">
              <CheckCircle className="w-4 h-4" />
              Taille OK / Compressées
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-app-success">{compressedVideos}</div>
            <p className="text-xs text-app-text-muted/80 mt-1">{formatSize(compressedSize)} compressé au total</p>
          </CardContent>
        </Card>

        <Card className="bg-app-surface border-app-border">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-app-text-muted flex items-center gap-2">
              <TrendingDown className="w-4 h-4" />
              Espace économisé
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-primary">{formatSize(spaceSaved)}</div>
            <p className="text-xs text-app-text-muted/80 mt-1">{spaceSavedPercent.toFixed(1)}% de réduction</p>
          </CardContent>
        </Card>
      </div>

      {/* Status Details + Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Status Breakdown */}
        <Card className="bg-app-surface border-app-border lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-app-text flex items-center gap-2">
              <Minimize2 className="w-5 h-5 text-primary" />
              État du traitement
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {/* In progress */}
              {compressingVideos > 0 && (
                <div className="bg-primary/10 border border-primary/20 rounded-lg p-4">
                  <div className="flex items-center gap-3">
                    <Loader2 className="w-5 h-5 text-primary animate-spin" />
                    <span className="text-primary font-medium">Encodage en cours</span>
                    <span className="text-app-text-muted text-sm">{compressingVideos} fichier(s)</span>
                  </div>
                </div>
              )}

              {errorVideos > 0 && (
                <div className="bg-app-error/10 border border-app-error/20 rounded-lg p-4">
                  <div className="flex items-center gap-3">
                    <XCircle className="w-5 h-5 text-app-error" />
                    <span className="text-app-error font-medium">{errorVideos} erreur(s)</span>
                  </div>
                </div>
              )}

              {/* Status grid */}
              <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
                <div className="bg-muted/50 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-app-text-muted">{globalStats.UNTESTED}</div>
                  <div className="text-xs text-app-text-muted/80">Non scanné</div>
                </div>
                <div className="bg-muted/50 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-app-warning">{globalStats.SHOULD_COMPRESS + globalStats.FORCE_COMPRESS}</div>
                  <div className="text-xs text-app-text-muted/80">À compresser</div>
                </div>
                <div className="bg-muted/50 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-primary">{compressingVideos}</div>
                  <div className="text-xs text-app-text-muted/80">En cours</div>
                </div>
                <div className="bg-muted/50 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-app-success">{compressedVideos}</div>
                  <div className="text-xs text-app-text-muted/80">Taille OK / Terminées</div>
                </div>
                <div className="bg-muted/50 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-app-text-muted">{noProfileVideos}</div>
                  <div className="text-xs text-app-text-muted/80">Aucun profil</div>
                </div>
                <div className="bg-muted/50 rounded-lg p-3 text-center">
                  <div className="text-2xl font-bold text-app-text-muted/80">{bypassedVideos}</div>
                  <div className="text-xs text-app-text-muted/80">Exclues</div>
                </div>
              </div>

              {/* Space saved bar */}
              {totalOriginalSize > 0 && (
                <div className="mt-4">
                  <div className="flex justify-between text-sm text-app-text-muted mb-1">
                    <span>Espace économisé</span>
                    <span>{formatSize(spaceSaved)} sur {formatSize(totalOriginalSize)} ({spaceSavedPercent.toFixed(1)}%)</span>
                  </div>
                  <div className="w-full h-3 bg-muted rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-gradient-to-r from-primary to-app-success rounded-full transition-all"
                      style={{ width: `${Math.min(spaceSavedPercent, 100)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Quick Actions */}
        <Card className="bg-app-surface border-app-border">
          <CardHeader>
            <CardTitle className="text-app-text">Actions rapides</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button 
              className="w-full justify-start gap-2" 
              variant="default"
              onClick={handleEnqueueClick}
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

      {/* Charts — brique holaf charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="bg-app-surface border-app-border">
          <CardHeader>
            <CardTitle className="text-app-text">Répartition des vidéos</CardTitle>
          </CardHeader>
          <CardContent>
            <StatusDonut stats={globalStats} />
          </CardContent>
        </Card>
        <Card className="bg-app-surface border-app-border">
          <CardHeader>
            <CardTitle className="text-app-text">Vidéos par bibliothèque</CardTitle>
          </CardHeader>
          <CardContent>
            <LibraryBars libraries={libraries} />
          </CardContent>
        </Card>
      </div>

      {/* Libraries Overview */}
      <Card className="bg-app-surface border-app-border">
        <CardHeader>
          <CardTitle className="text-app-text flex items-center gap-2">
            <FolderOpen className="w-5 h-5 text-app-purple" />
            Bibliothèques
          </CardTitle>
        </CardHeader>
        <CardContent>
          {libraries.length === 0 ? (
            <div className="text-center py-8">
              <FolderOpen className="w-12 h-12 text-app-text-faint mx-auto mb-4" />
              <h3 className="text-lg font-medium text-app-text-secondary mb-2">Aucune bibliothèque</h3>
              <p className="text-sm text-app-text-muted/80">Ajoutez une bibliothèque pour commencer.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {libraries.map(lib => (
                <div 
                  key={lib.id} 
                  className="bg-muted/50 rounded-lg p-4 cursor-pointer hover:bg-muted transition-colors"
                  onClick={() => onSelectLibrary(lib.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectLibrary(lib.id); } }}
                  aria-label={`Ouvrir la bibliothèque ${lib.name}`}
                >
                  <div className="flex items-start justify-between mb-2">
                    <h3 className="font-medium text-app-text">{lib.name}</h3>
                  </div>
                  <p className="text-xs text-app-text-muted mb-3 line-clamp-1">{lib.path}</p>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-app-text-muted/80">{lib.videoCount || 0} vidéos</span>
                    <span className="text-app-text-muted/80">{formatSize(lib.totalSize)}</span>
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