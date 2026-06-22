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
  Clock
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { FileBrowser } from '@/components/FileBrowser';
import { formatSize } from '@/lib/utils';
import type { Library, CompressionProfile, LibraryStats } from '@/types';

interface LibrariesProps {
  libraries: Library[];
  profiles: CompressionProfile[];
  libraryStats: Record<string, LibraryStats>;
  onAdd: (library: Omit<Library, 'id' | 'videoCount' | 'totalSize' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdate: (id: string, updates: Partial<Library>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onScan: (id: string) => void;
  onSelectLibrary: (id: string) => void;
}

export function Libraries({ 
  libraries, 
  profiles, 
  libraryStats,
  onAdd, 
  onUpdate, 
  onDelete, 
  onScan,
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
    scanInterval: 60,
  });

  // Track active library scans for progress indicators
  const [activeScans, setActiveScans] = useState<Record<string, { state: string; progress: number }>>({});

  useEffect(() => {
    const fetchScans = async () => {
      try {
        const res = await fetch('/api/scans/active');
        if (res.ok) {
          const data: { libraryId: string; state: string; progress: number }[] = await res.json();
          const map: Record<string, { state: string; progress: number }> = {};
          for (const s of data) map[s.libraryId] = { state: s.state, progress: s.progress };
          setActiveScans(map);
        }
      } catch {}
    };
    fetchScans();
    const interval = setInterval(fetchScans, 5000);
    return () => clearInterval(interval);
  }, []);

  const handleAdd = () => {
    setEditingLibrary(null);
    setFormData({
      name: '',
      path: '',
      description: '',
      profileIds: [],
      autoScan: false,
      scanInterval: 60,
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
      scanInterval: library.scanInterval || 60,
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

  const handleDelete = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm('Are you sure you want to delete this library?')) {
      onDelete(id);
    }
  };

  const handleScan = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    onScan(id);
  };

  const getLibraryStats = (library: Library): LibraryStats => {
    return libraryStats[library.id] || { total: 0, UNTESTED: 0, SIZE_OK: 0, SHOULD_COMPRESS: 0, COMPRESSING: 0, BYPASSED: 0, FORCE_COMPRESS: 0, ERROR: 0 };
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-white">Bibliothèques</h2>
          <p className="text-slate-400 mt-1">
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
              className="bg-slate-900 border-slate-800 cursor-pointer hover:border-slate-700 transition-colors group overflow-hidden"
              onClick={() => onSelectLibrary(library.id)}
            >
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 bg-gradient-to-br from-purple-500 to-pink-600 rounded-lg flex items-center justify-center">
                      <FolderOpen className="w-6 h-6 text-white" />
                    </div>
                    <div className="min-w-0">
                      <CardTitle className="text-white text-lg truncate">{library.name}</CardTitle>
                      <p className="text-sm text-slate-400 truncate">{library.path}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <Button 
                      variant="ghost" 
                      size="icon"
                      onClick={(e) => handleScan(library.id, e)}
                      className="text-slate-400 hover:text-blue-400"
                      title="Scanner"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </Button>
                    <Button 
                      variant="ghost" 
                      size="icon"
                      onClick={(e) => handleEdit(library, e)}
                      className="text-slate-400 hover:text-white"
                      title="Modifier"
                    >
                      <Edit2 className="w-4 h-4" />
                    </Button>
                    <Button 
                      variant="ghost" 
                      size="icon"
                      onClick={(e) => handleDelete(library.id, e)}
                      className="text-slate-400 hover:text-red-400"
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
                  <p className="text-sm text-slate-400 line-clamp-2">{library.description}</p>
                )}

                {/* Scanning indicator */}
                {activeScans[library.id] && (
                  <div className="bg-blue-500/10 border border-blue-500/20 rounded-lg p-3">
                    <div className="flex items-center gap-2 mb-2">
                      <RefreshCw className="w-4 h-4 text-blue-400 animate-spin" />
                      <span className="text-sm text-blue-400 font-medium">
                        {activeScans[library.id].state === 'scanning' ? 'Scan en cours...' : 'Scan en attente...'}
                      </span>
                      {activeScans[library.id].progress > 0 && (
                        <span className="text-xs text-blue-300 ml-auto">{activeScans[library.id].progress}%</span>
                      )}
                    </div>
                    {/* Progress bar */}
                    <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-blue-500 to-cyan-400 rounded-full transition-all duration-500"
                        style={{ width: `${Math.max(activeScans[library.id].progress, 5)}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Stats */}
                <div className="grid grid-cols-4 gap-2">
                  <div className="bg-slate-800/50 rounded-lg p-2 text-center">
                    <div className="text-lg font-bold text-white">{stats.total}</div>
                    <div className="text-xs text-slate-500">Total</div>
                  </div>
                  <div className="bg-slate-800/50 rounded-lg p-2 text-center">
                    <div className="text-lg font-bold text-amber-400">{stats.UNTESTED + stats.SHOULD_COMPRESS + stats.FORCE_COMPRESS}</div>
                    <div className="text-xs text-slate-500">En attente</div>
                  </div>
                  <div className="bg-slate-800/50 rounded-lg p-2 text-center">
                    <div className="text-lg font-bold text-green-400">{stats.SIZE_OK}</div>
                    <div className="text-xs text-slate-500">Taille OK</div>
                  </div>
                  <div className="bg-slate-800/50 rounded-lg p-2 text-center">
                    <div className="text-lg font-bold text-slate-400">{stats.BYPASSED}</div>
                    <div className="text-xs text-slate-500">Exclues</div>
                  </div>
                </div>

                {/* Assigned profiles */}
                <div>
                  <div className="text-xs text-slate-500 mb-2">Profils assignés :</div>
                  <div className="flex flex-wrap gap-1">
                    {library.profileIds.length === 0 ? (
                      <span className="text-sm text-slate-500 italic">Aucun profil</span>
                    ) : (
                      library.profileIds.map(pid => {
                        const profile = profiles.find(p => p.id === pid);
                        return profile ? (
                          <Badge key={pid} variant="secondary" className="bg-blue-500/20 text-blue-400">
                            {profile.name}
                          </Badge>
                        ) : null;
                      })
                    )}
                  </div>
                </div>

                {/* Footer info */}
                <div className="flex items-center justify-between pt-3 border-t border-slate-800 text-sm">
                  <div className="flex items-center gap-4">
                    <span className="flex items-center gap-1 text-slate-400">
                      <HardDrive className="w-4 h-4" />
                      {formatSize(library.totalSize)}
                    </span>
                    {library.autoScan && (
                      <span className="flex items-center gap-1 text-green-400">
                        <Clock className="w-4 h-4" />
                        Auto ({library.scanInterval}min)
                      </span>
                    )}
                  </div>
                  <ChevronRight className="w-5 h-5 text-slate-600" />
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Add/Edit Library Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-lg bg-slate-900 border-slate-800">
          <DialogHeader>
            <DialogTitle className="text-white">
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
                className="bg-slate-800 border-slate-700 mt-1"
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
                  className="bg-slate-800 border-slate-700 flex-1"
                />
                <Button 
                  type="button" 
                  variant="secondary"
                  onClick={() => setIsFileBrowserOpen(true)}
                  className="bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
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
                className="bg-slate-800 border-slate-700 mt-1"
              />
            </div>

            <div>
              <Label>Profils de compression</Label>
              <div className="mt-2 space-y-2 max-h-40 overflow-y-auto p-2 bg-slate-950 rounded-md border border-slate-800">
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
                    <Label htmlFor={`profile-${profile.id}`} className="text-sm cursor-pointer text-slate-300 hover:text-white">
                      {profile.name}
                    </Label>
                  </div>
                ))}
                {profiles.length === 0 && (
                  <p className="text-sm text-slate-500 italic">Aucun profil disponible</p>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between pt-4 border-t border-slate-800">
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
                  <Label className="text-sm text-slate-400">Toutes les</Label>
                  <Input
                    type="number"
                    min="1"
                    value={formData.scanInterval}
                    onChange={(e) => setFormData({ ...formData, scanInterval: parseInt(e.target.value) || 60 })}
                    className="w-20 bg-slate-800 border-slate-700 text-center"
                  />
                  <Label className="text-sm text-slate-400">min</Label>
                </div>
              )}
            </div>
          </div>

          <DialogFooter>
            {saveError && (
              <p className="text-sm text-red-400 mr-auto">{saveError}</p>
            )}
            <Button variant="outline" onClick={() => setIsDialogOpen(false)} className="border-slate-700 hover:bg-slate-800">
              <X className="w-4 h-4 mr-2" />
              Annuler
            </Button>
            <Button onClick={handleSave} disabled={saving} className="bg-blue-600 hover:bg-blue-700 text-white">
              <Save className="w-4 h-4 mr-2" />
              {editingLibrary ? 'Mettre à jour' : 'Créer'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* File Browser Dialog (separated to avoid Radix z-index conflicts) */}
      <Dialog open={isFileBrowserOpen} onOpenChange={setIsFileBrowserOpen}>
        <DialogContent className="max-w-2xl bg-slate-900 border-slate-800">
          <DialogHeader>
            <DialogTitle className="text-white">Sélectionner le dossier source</DialogTitle>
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
        </DialogContent>
      </Dialog>
    </div>
  );
}