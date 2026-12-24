import { useState, useEffect } from 'react';
import { 
  Plus, 
  Edit2, 
  Trash2, 
  FolderOpen, 
  RefreshCw, 
  Save,
  X,
  ChevronRight,
  HardDrive,
  Clock,
  Zap,
  TrendingDown
} from '@/components/icons';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { FileBrowser } from '@/components/FileBrowser';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { formatSize } from '@/lib/utils';
import { api } from '@/lib/api';
import { confirmAction } from '@/lib/modal';
import type { Library, CompressionProfile, LibraryStats } from '@/types';

interface LibrariesProps {
  libraries: Library[];
  profiles: CompressionProfile[];
  libraryStats: Record<string, LibraryStats>;
  onAdd: (library: Omit<Library, 'id' | 'videoCount' | 'totalSize' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdate: (id: string, updates: Partial<Library>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onScan: (id: string) => void;
  onForceScan: (id: string) => void;
  onSelectLibrary: (id: string) => void;
}

// Must stay in sync with the backend default (engine.ts:218): the scheduler
// uses `(lib.scanInterval || 60) * 60 * 1000` to compute the auto-scan cadence.
const DEFAULT_SCAN_INTERVAL_MIN = 60;

/**
 * Compute a human-readable countdown until the next auto-scan.
 * Returns null when autoScan is disabled, no lastScan is available,
 * or the next scan time has already passed.
 */
function getNextScanCountdown(library: Library, now: number): string | null {
  if (!library.autoScan || !library.lastScan) return null;
  const intervalMin = library.scanInterval || DEFAULT_SCAN_INTERVAL_MIN;
  const lastScanMs = new Date(library.lastScan).getTime();
  if (isNaN(lastScanMs)) return null;
  const nextScanMs = lastScanMs + intervalMin * 60_000;
  const remainingMs = nextScanMs - now;
  if (remainingMs <= 0) return null; // due/overdue — scheduler will pick it up
  if (remainingMs < 60_000) return 'Prochain scan imminent';
  const remainingMin = Math.ceil(remainingMs / 60_000);
  return `Prochain scan dans ${remainingMin}min`;
}

/**
 * Displays the countdown to the next auto-scan for a library.
 * Renders nothing when the countdown is unavailable (autoScan disabled,
 * no lastScan, or the next scan time has already passed).
 */
function NextScanCountdown({ library, now }: { library: Library; now: number }) {
  const countdown = getNextScanCountdown(library, now);
  if (!countdown) return null;
  return (
    <div className="flex items-center gap-2 text-sm text-app-text-muted">
      <Clock className="w-4 h-4" />
      <span>{countdown}</span>
    </div>
  );
}

export function Libraries({ 
  libraries, 
  profiles, 
  libraryStats,
  onAdd, 
  onUpdate, 
  onDelete, 
  onScan,
  onForceScan,
  onSelectLibrary 
}: LibrariesProps) {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isFileBrowserOpen, setIsFileBrowserOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [editingLibrary, setEditingLibrary] = useState<Library | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    path: '',
    description: '',
    profileIds: [] as string[],
    autoScan: false,
    watchFs: false,
    scanInterval: DEFAULT_SCAN_INTERVAL_MIN,
  });

  // Track active library scans from backend polling
  const [activeScans, setActiveScans] = useState<Record<string, { state: string; progress: number }>>({});
  // Track locally-requested scans for immediate feedback
  const [requestedScans, setRequestedScans] = useState<Set<string>>(new Set());
  // Clock tick to refresh the "next scan" countdown display
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const fetchScans = async () => {
      try {
        const data = await api.get<{ libraryId: string; state: string; progress: number }[]>('/api/scans/active', { timeout: 10_000 }); // > 3s poll period: only abort on genuine hangs
        const map: Record<string, { state: string; progress: number }> = {};
        for (const s of data) map[s.libraryId] = { state: s.state, progress: s.progress };
        setActiveScans(map);

        // If a locally-requested scan is no longer in active/waiting,
        // the scan has completed — remove from requestedScans
        setRequestedScans(prev => {
          const stillRunning = new Set<string>();
          for (const id of prev) {
            if (map[id]) stillRunning.add(id); // still active
          }
          return stillRunning;
        });
      } catch {}
    };
    fetchScans();
    const interval = setInterval(fetchScans, 3000);
    return () => clearInterval(interval);
  }, []);

  // Clock tick decoupled from the network poll so the countdown keeps ticking
  // even if a fetch hangs. Only runs while a countdown is actually visible.
  // Note: browsers throttle setInterval in background tabs (~1/min), so the
  // countdown self-corrects on the next tick once the tab regains focus.
  const hasVisibleCountdown = libraries.some(l =>
    l.autoScan && l.lastScan && !activeScans[l.id] && !requestedScans.has(l.id));
  useEffect(() => {
    if (!hasVisibleCountdown) return;
    const tick = () => setNow(Date.now());
    tick();
    const clock = setInterval(tick, 1000);
    return () => clearInterval(clock);
  }, [hasVisibleCountdown]);

  const handleAdd = () => {
    setEditingLibrary(null);
    setFormData({
      name: '',
      path: '',
      description: '',
      profileIds: [],
      autoScan: false,
      watchFs: false,
      scanInterval: DEFAULT_SCAN_INTERVAL_MIN,
    });
    setIsDialogOpen(true);
  };

  const handleEdit = (library: Library, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingLibrary(library);
    setFormData({
      name: library.name,
      path: library.path,
      description: library.description || '',
      profileIds: library.profileIds,
      autoScan: library.autoScan,
      watchFs: library.watchFs ?? false,
      scanInterval: library.scanInterval || DEFAULT_SCAN_INTERVAL_MIN,
    });
    setIsDialogOpen(true);
  };

  const handleSave = async () => {
    if (!formData.name.trim() || !formData.path.trim()) return;
    setSaving(true);
    setSaveError(null);
    try {
      if (editingLibrary) {
        await onUpdate(editingLibrary.id, formData);
      } else {
        await onAdd(formData);
      }
      setIsDialogOpen(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save library';
      setSaveError(message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (id: string) => {
    onDelete(id);
  };

  const handleDeleteClick = async (library: Library, e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await confirmAction({
      title: 'Supprimer la bibliothèque',
      description: `Voulez-vous vraiment supprimer « ${library.name} » ? Les vidéos référencées seront également supprimées de la base de données.`,
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (ok) handleDelete(library.id);
  };

  const handleScan = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    // Immediate local feedback
    setRequestedScans(prev => new Set(prev).add(id));
    onScan(id);
  };

  const handleForceScan = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setRequestedScans(prev => new Set(prev).add(id));
    onForceScan(id);
  };

  const getLibraryStats = (library: Library): LibraryStats => {
    return libraryStats[library.id] || { total: 0, UNTESTED: 0, SIZE_OK: 0, NO_PROFILE: 0, SHOULD_COMPRESS: 0, COMPRESSING: 0, BYPASSED: 0, FORCE_COMPRESS: 0, ERROR: 0 };
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-app-text">Bibliothèques</h2>
          <p className="text-app-text-muted mt-1">
            Gérer les dossiers sources et assigner les profils de compression
          </p>
        </div>
        <Button onClick={handleAdd} className="gap-2">
          <Plus className="w-4 h-4" />
          Nouvelle bibliothèque
        </Button>
      </div>

      {/* Libraries Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
        {libraries.map((library) => {
          const stats = getLibraryStats(library);
          return (
            <Card 
              key={library.id} 
              className="bg-app-surface border-app-border cursor-pointer hover:border-app-border-light transition-colors group overflow-hidden"
              onClick={() => onSelectLibrary(library.id)}
            >
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 bg-gradient-to-br from-app-purple to-app-purple/70 rounded-lg flex items-center justify-center">
                      <FolderOpen className="w-6 h-6 text-app-text" />
                    </div>
                    <div className="min-w-0">
                      <CardTitle className="text-app-text text-lg truncate">{library.name}</CardTitle>
                      <p className="text-sm text-app-text-muted truncate">{library.path}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button 
                          variant="ghost" 
                          size="icon"
                          onClick={(e) => handleScan(library.id, e)}
                          className="text-app-text-muted hover:text-primary"
                          aria-label="Scanner"
                          title="Scanner"
                        >
                          <RefreshCw className="w-4 h-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="bg-muted border-app-border-light">
                        <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleForceScan(library.id, e as any); }}>
                          <Zap className="w-4 h-4 mr-2" />
                          Scan forcé
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    <Button 
                      variant="ghost" 
                      size="icon"
                      onClick={(e) => handleEdit(library, e)}
                      className="text-app-text-muted hover:text-app-text"
                      aria-label="Modifier"
                      title="Modifier"
                    >
                      <Edit2 className="w-4 h-4" />
                    </Button>
                    <Button 
                      variant="ghost" 
                      size="icon"
                      onClick={(e) => handleDeleteClick(library, e)}
                      className="text-app-text-muted hover:text-app-error"
                      aria-label="Supprimer"
                      title="Supprimer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Description */}
                {library.description && (
                  <p className="text-sm text-app-text-muted line-clamp-2">{library.description}</p>
                )}

                {/* Scanning indicator */}
                {(activeScans[library.id] || requestedScans.has(library.id)) && (
                  <div className="bg-primary/10 border border-primary/20 rounded-lg p-3">
                    <div className="flex items-center gap-2 mb-2">
                      <RefreshCw className={`w-4 h-4 text-primary ${activeScans[library.id] ? 'animate-spin' : ''}`} />
                      <span className="text-sm text-primary font-medium">
                        {activeScans[library.id]
                          ? (activeScans[library.id].state === 'scanning' ? 'Scan en cours...' : 'Scan en attente...')
                          : 'Scan demandé...'}
                      </span>
                      {activeScans[library.id]?.progress && activeScans[library.id].progress > 0 ? (
                        <span className="text-xs text-primary/80 ml-auto">{activeScans[library.id].progress}%</span>
                      ) : null}
                    </div>
                    {/* Progress bar */}
                    <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-primary to-primary/70 rounded-full transition-all duration-500"
                        style={{ width: `${Math.max(activeScans[library.id]?.progress || 0, 5)}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Next auto-scan countdown (only when no scan is running) */}
                {!activeScans[library.id] && !requestedScans.has(library.id) && (
                  <NextScanCountdown library={library} now={now} />
                )}

                {/* Stats */}
                <div className="grid grid-cols-6 gap-1.5">
                  <div className="bg-muted/50 rounded-md p-1.5 text-center">
                    <div className="text-base font-bold text-app-text leading-tight">{stats.total}</div>
                    <div className="text-[10px] text-app-text-muted">Total</div>
                  </div>
                  <div className="bg-muted/50 rounded-md p-1.5 text-center">
                    <div className="text-base font-bold text-app-warning leading-tight">{stats.UNTESTED + stats.SHOULD_COMPRESS + stats.FORCE_COMPRESS}</div>
                    <div className="text-[10px] text-app-text-muted">En attente</div>
                  </div>
                  <div className="bg-muted/50 rounded-md p-1.5 text-center">
                    <div className="text-base font-bold text-app-success leading-tight">{stats.SIZE_OK}</div>
                    <div className="text-[10px] text-app-text-muted">Taille OK</div>
                  </div>
                  <div className="bg-muted/50 rounded-md p-1.5 text-center">
                    <div className="text-base font-bold text-app-text-muted leading-tight">{stats.NO_PROFILE ?? 0}</div>
                    <div className="text-[10px] text-app-text-muted">Aucun profil</div>
                  </div>
                  <div className="bg-muted/50 rounded-md p-1.5 text-center">
                    <div className="text-base font-bold text-app-text-muted leading-tight">{stats.BYPASSED}</div>
                    <div className="text-[10px] text-app-text-muted">Exclues</div>
                  </div>
                  <div className="bg-muted/50 rounded-md p-1.5 text-center">
                    <div className={`text-base font-bold leading-tight ${stats.ERROR > 0 ? 'text-app-error' : 'text-app-text-muted'}`}>{stats.ERROR}</div>
                    <div className="text-[10px] text-app-text-muted">Erreurs</div>
                  </div>
                </div>

                {/* Assigned profiles */}
                <div>
                  <div className="text-xs text-app-text-muted/80 mb-2">Profils assignés :</div>
                  <div className="flex flex-wrap gap-1">
                    {library.profileIds.length === 0 ? (
                      <span className="text-sm text-app-text-muted/80 italic">Aucun profil</span>
                    ) : (
                      library.profileIds.map(pid => {
                        const profile = profiles.find(p => p.id === pid);
                        return profile ? (
                          <Badge key={pid} variant="secondary" className="bg-primary/20 text-primary">
                            {profile.name}
                          </Badge>
                        ) : null;
                      })
                    )}
                  </div>
                </div>

                {/* Footer info */}
                <div className="flex items-center justify-between pt-2 border-t border-app-border text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="flex items-center gap-1 text-app-text-muted">
                      <HardDrive className="w-3.5 h-3.5" />
                      {formatSize(library.totalSize)}
                    </span>
                    {library.spaceSaved != null && Number(library.spaceSaved) > 0 && (
                      <span className="flex items-center gap-1 text-app-success" title="Espace économisé par compression">
                        <TrendingDown className="w-3.5 h-3.5" />
                        {formatSize(library.spaceSaved)} économisés
                      </span>
                    )}
                    {library.autoScan && (
                      <span className="flex items-center gap-1 text-app-success">
                        <Clock className="w-3.5 h-3.5" />
                        Auto ({library.scanInterval || DEFAULT_SCAN_INTERVAL_MIN}min)
                      </span>
                    )}
                    {library.watchFs && (
                      <span className="flex items-center gap-1 text-primary" title="Surveillance du dossier (fs.watch)">
                        <Zap className="w-3.5 h-3.5" />
                        FS
                      </span>
                    )}
                  </div>
                  <ChevronRight className="w-4 h-4 text-app-text-faint" />
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Add/Edit Library Dialog (with integrated FileBrowser) */}
      <Dialog open={isDialogOpen} onOpenChange={(open) => { setIsDialogOpen(open); if (!open) setIsFileBrowserOpen(false); }}>
        <DialogContent className={`${isFileBrowserOpen ? 'max-w-2xl' : 'max-w-lg'} bg-app-surface border-app-border`}>
          {isFileBrowserOpen ? (
            <>
              <DialogHeader>
                <DialogTitle className="text-app-text">Sélectionner le dossier source</DialogTitle>
              </DialogHeader>
              <div className="py-4">
                <FileBrowser 
                  initialPath={formData.path || '/'}
                  onSelect={(selectedPath) => {
                    setFormData({ ...formData, path: selectedPath });
                    setIsFileBrowserOpen(false);
                  }} 
                />
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setIsFileBrowserOpen(false)} className="border-app-border-light hover:bg-muted">
                  Retour au formulaire
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle className="text-app-text">
                  {editingLibrary ? 'Modifier la bibliothèque' : 'Nouvelle bibliothèque'}
                </DialogTitle>
              </DialogHeader>
              
              <div className="space-y-4 py-4">
                <div>
                  <Label htmlFor="lib-name">Nom</Label>
                  <Input
                    id="lib-name"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="ex: Films"
                    className="bg-muted border-app-border-light mt-1"
                  />
                </div>
                
                <div>
                  <Label htmlFor="lib-path">Chemin serveur</Label>
                  <div className="flex gap-2 mt-1">
                    <Input
                      id="lib-path"
                      value={formData.path}
                      onChange={(e) => setFormData({ ...formData, path: e.target.value })}
                      placeholder="/media/films"
                      className="bg-muted border-app-border-light flex-1"
                    />
                    <Button 
                      type="button" 
                      variant="secondary"
                      onClick={() => setIsFileBrowserOpen(true)}
                      className="bg-muted hover:bg-app-border-light text-app-text-secondary border border-app-border-light"
                    >
                      <FolderOpen className="w-4 h-4 mr-2" />
                      Parcourir
                    </Button>
                  </div>
                </div>
                
                <div>
                  <Label htmlFor="lib-desc">Description</Label>
                  <Input
                    id="lib-desc"
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    placeholder="Description optionnelle..."
                    className="bg-muted border-app-border-light mt-1"
                  />
                </div>

                <div>
                  <Label>Profils de compression</Label>
                  <div className="mt-2 space-y-2 max-h-40 overflow-y-auto p-2 bg-app-base rounded-md border border-app-border">
                    {profiles.map(profile => (
                      <div key={profile.id} className="flex items-center gap-2">
                        <Checkbox
                          id={`profile-${profile.id}`}
                          checked={formData.profileIds.includes(profile.id)}
                          onCheckedChange={(checked) => {
                            if (checked) {
                              setFormData({ ...formData, profileIds: [...formData.profileIds, profile.id] });
                            } else {
                              setFormData({ 
                                ...formData, 
                                profileIds: formData.profileIds.filter(id => id !== profile.id) 
                              });
                            }
                          }}
                        />
                        <Label htmlFor={`profile-${profile.id}`} className="text-sm cursor-pointer text-app-text-secondary hover:text-app-text">
                          {profile.name}
                        </Label>
                      </div>
                    ))}
                    {profiles.length === 0 && (
                      <p className="text-sm text-app-text-muted/80 italic">Aucun profil disponible</p>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-4 border-t border-app-border">
                  <div className="flex items-center gap-2">
                    <Switch
                      id="auto-scan"
                      checked={formData.autoScan}
                      onCheckedChange={(checked) => setFormData({ ...formData, autoScan: checked })}
                    />
                    <Label htmlFor="auto-scan" className="cursor-pointer">
                      Scan automatique
                    </Label>
                  </div>
                  {formData.autoScan && (
                    <div className="flex items-center gap-2">
                      <Label className="text-sm text-app-text-muted">Toutes les</Label>
                      <Input
                        type="number"
                        min="1"
                        value={formData.scanInterval}
                        onChange={(e) => setFormData({ ...formData, scanInterval: parseInt(e.target.value) || 60 })}
                        className="w-20 bg-muted border-app-border-light text-center"
                      />
                      <Label className="text-sm text-app-text-muted">min</Label>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <Switch
                    id="watch-fs"
                    checked={formData.watchFs}
                    onCheckedChange={(checked) => setFormData({ ...formData, watchFs: checked })}
                  />
                  <Label htmlFor="watch-fs" className="cursor-pointer">
                    Surveillance du dossier (FS)
                  </Label>
                  <span className="text-xs text-app-text-muted">
                    scans ciblés des fichiers ajoutés/modifiés/supprimés
                  </span>
                </div>
              </div>

              <DialogFooter>
                {saveError && (
                  <p className="text-sm text-app-error mr-auto">{saveError}</p>
                )}
                <Button variant="outline" onClick={() => setIsDialogOpen(false)} className="border-app-border-light hover:bg-muted">
                  <X className="w-4 h-4 mr-2" />
                  Annuler
                </Button>
                <Button onClick={handleSave} disabled={saving} className="bg-primary hover:bg-primary text-app-text">
                  <Save className="w-4 h-4 mr-2" />
                  {editingLibrary ? 'Mettre à jour' : 'Créer'}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}