import { useState, useEffect, useCallback } from 'react';
import { 
  ArrowLeft, Film, Clock, Monitor, CheckCircle, XCircle, AlertCircle,
  Loader2, Ban, Play, Search, Filter, MoreHorizontal,
  ArrowUpDown, ArrowUp, ArrowDown, ChevronLeft, ChevronRight,
  RotateCcw, Undo2, Trash2, RefreshCw, Edit2
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatSize } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { Library, CompressionProfile } from '@/types';

interface LibraryDetailProps {
  library: Library;
  profiles: CompressionProfile[];
  onBack: () => void;
  onScanLibrary: (id: string) => void;
  onDeleteLibrary: (id: string) => void;
  onSetOverride: (videoId: string, status: 'BYPASSED' | 'FORCE_COMPRESS', reason?: string) => Promise<void>;
  onSetOverrideBulk: (videoIds: string[], status: 'BYPASSED' | 'FORCE_COMPRESS', reason?: string) => Promise<any>;
  onDeleteVideo: (videoId: string) => Promise<void>;
  onRetryVideo: (videoId: string) => Promise<void>;
  onRestoreVideo: (videoId: string) => Promise<void>;
}

export function LibraryDetail({ 
  library, 
  profiles, 
  onBack, 
  onScanLibrary,
  onDeleteLibrary,
  onSetOverride,
  onSetOverrideBulk,
  onDeleteVideo,
  onRetryVideo,
  onRestoreVideo
}: LibraryDetailProps) {
  // Data State
  const [serverVideos, setServerVideos] = useState<any[]>([]);
  const [stats, setStats] = useState({ total: 0, pending: 0, compressed: 0, bypassed: 0, compressing: 0, totalSize: 0 });
  const [isLoading, setIsLoading] = useState(false);
  
  // Pagination & Sort State
  const [page, setPage] = useState(1);
  const [limit] = useState(50);
  const [totalVideos, setTotalVideos] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [sortBy, setSortBy] = useState('filename');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  // Filters State
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [codecFilter, setCodecFilter] = useState('all');
  const [compressedFilter, setCompressedFilter] = useState('all');

  // Debounced search: only update after user stops typing for 300ms
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Selection State
  const [selectedVideos, setSelectedVideos] = useState<Set<string>>(new Set());
  const [isBypassDialogOpen, setIsBypassDialogOpen] = useState(false);
  const [bypassReason, setBypassReason] = useState('');

  const fetchStats = useCallback(async () => {
    try {
      const res = await fetch(`/api/libraries/${library.id}/stats`);
      if (res.ok) {
        const data = await res.json();
        setStats({
          total: data.total,
          pending: data.SHOULD_COMPRESS + data.UNTESTED + data.FORCE_COMPRESS,
          compressed: data.compressedStats?.count || 0,
          bypassed: data.BYPASSED,
          compressing: data.COMPRESSING,
          totalSize: data.totalSize
        });
      }
    } catch (e) {
      console.error('Failed to fetch stats', e);
    }
  }, [library.id]);

  const fetchVideos = useCallback(async () => {
    setIsLoading(true);
    try {
      const queryParams = new URLSearchParams({
        page: page.toString(),
        limit: limit.toString(),
        sortBy,
        sortOrder,
        ...(debouncedSearch && { search: debouncedSearch }),
        ...(statusFilter !== 'all' && { status: statusFilter }),
        ...(codecFilter !== 'all' && { codec: codecFilter }),
        ...(compressedFilter !== 'all' && { isCompressed: compressedFilter })
      });
      
      const res = await fetch(`/api/libraries/${library.id}/videos?${queryParams}`);
      if (res.ok) {
        const data = await res.json();
        setServerVideos(data.data);
        setTotalVideos(data.total);
        setTotalPages(data.totalPages);
      }
    } catch (e) {
      console.error('Failed to fetch videos', e);
    } finally {
      setIsLoading(false);
    }
  }, [library.id, page, limit, sortBy, sortOrder, debouncedSearch, statusFilter, codecFilter, compressedFilter]);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  useEffect(() => {
    fetchVideos();
  }, [fetchVideos]);

  // Refresh stats periodically
  useEffect(() => {
    const interval = setInterval(fetchStats, 10000);
    return () => clearInterval(interval);
  }, [fetchStats]);

  // Handlers
  const handleSort = (field: string) => {
    if (sortBy === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(field);
      setSortOrder('asc');
    }
    setPage(1);
  };

  const SortIcon = ({ field }: { field: string }) => {
    if (sortBy !== field) return <ArrowUpDown className="w-3 h-3 ml-2 text-slate-600" />;
    return sortOrder === 'asc' ? <ArrowUp className="w-3 h-3 ml-2 text-blue-400" /> : <ArrowDown className="w-3 h-3 ml-2 text-blue-400" />;
  };

  const formatDuration = (seconds: number) => {
    if (!seconds) return '-';
    const hours = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    if (hours > 0) return `${hours}h ${mins}m`;
    if (mins > 0) return `${mins}m ${secs}s`;
    return `${secs}s`;
  };

  const getStatusBadge = (status: string, bypassReason?: string | null) => {
    switch (status) {
      case 'UNTESTED':
        return <Badge className="bg-slate-500/20 text-slate-400 border-slate-500/30">En attente scan</Badge>;
      case 'SIZE_OK':
        return <Badge className="bg-green-500/20 text-green-400 border-green-500/30"><CheckCircle className="w-3 h-3 mr-1" />Taille OK</Badge>;
      case 'SHOULD_COMPRESS':
        return <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/30"><AlertCircle className="w-3 h-3 mr-1" />À compresser</Badge>;
      case 'COMPRESSING':
        return <Badge className="bg-blue-500/20 text-blue-400 border-blue-500/30"><Loader2 className="w-3 h-3 mr-1 animate-spin" />En cours</Badge>;
      case 'BYPASSED':
        return (
          <Badge className="bg-slate-500/20 text-slate-400 border-slate-500/30">
            <Ban className="w-3 h-3 mr-1" />
            Bypassée
            {bypassReason && (
              <span className="ml-1 italic" title={bypassReason}>({bypassReason.length > 20 ? `${bypassReason.slice(0, 20)}...` : bypassReason})</span>
            )}
          </Badge>
        );
      case 'FORCE_COMPRESS':
        return <Badge className="bg-purple-500/20 text-purple-400 border-purple-500/30">Forcée</Badge>;
      case 'ERROR':
        return <Badge className="bg-red-500/20 text-red-400 border-red-500/30"><XCircle className="w-3 h-3 mr-1" />Erreur</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  const getProfileName = (profileId?: string) => {
    if (!profileId) return '-';
    const profile = profiles.find(p => p.id === profileId);
    return profile ? profile.name : 'Profil inconnu';
  };

  const toggleSelectAll = () => {
    const currentIds = serverVideos.map(v => v.id);
    const allSelected = currentIds.every(id => selectedVideos.has(id));
    
    const newSelected = new Set(selectedVideos);
    if (allSelected) {
      currentIds.forEach(id => newSelected.delete(id));
    } else {
      currentIds.forEach(id => newSelected.add(id));
    }
    setSelectedVideos(newSelected);
  };

  const toggleSelectVideo = (videoId: string) => {
    const newSelected = new Set(selectedVideos);
    if (newSelected.has(videoId)) {
      newSelected.delete(videoId);
    } else {
      newSelected.add(videoId);
    }
    setSelectedVideos(newSelected);
  };

  const handleActionAndRefresh = async (action: () => Promise<void> | void) => {
    await action();
    await Promise.all([fetchVideos(), fetchStats()]);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Button variant="outline" size="icon" onClick={onBack}>
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div className="flex-1">
          <h2 className="text-2xl font-bold text-white">{library.name}</h2>
          <p className="text-slate-400 text-sm">{library.path} • {formatSize(stats.totalSize)}</p>
        </div>
        <Button variant="outline" size="icon" onClick={() => onScanLibrary(library.id)} title="Scanner">
          <RefreshCw className="w-4 h-4" />
        </Button>
        <Button variant="outline" size="icon" onClick={onBack} title="Modifier">
          <Edit2 className="w-4 h-4" />
        </Button>
        <Button 
          variant="outline" 
          size="icon" 
          onClick={() => { if (confirm('Supprimer cette bibliothèque ?')) { onDeleteLibrary(library.id); onBack(); } }}
          className="text-red-400 hover:text-red-300"
          title="Supprimer"
        >
          <Trash2 className="w-4 h-4" />
        </Button>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <Card className="bg-slate-900 border-slate-800"><CardContent className="pt-4"><div className="text-2xl font-bold text-white">{stats.total}</div><div className="text-xs text-slate-500">Total vidéos</div></CardContent></Card>
        <Card className="bg-slate-900 border-slate-800"><CardContent className="pt-4"><div className="text-2xl font-bold text-amber-400">{stats.pending}</div><div className="text-xs text-slate-500">En attente / À traiter</div></CardContent></Card>
        <Card className="bg-slate-900 border-slate-800"><CardContent className="pt-4"><div className="text-2xl font-bold text-blue-400">{stats.compressing}</div><div className="text-xs text-slate-500">En cours</div></CardContent></Card>
        <Card className="bg-slate-900 border-slate-800"><CardContent className="pt-4"><div className="text-2xl font-bold text-green-400">{stats.compressed}</div><div className="text-xs text-slate-500">Compressées / Taille OK</div></CardContent></Card>
        <Card className="bg-slate-900 border-slate-800"><CardContent className="pt-4"><div className="text-2xl font-bold text-slate-400">{stats.bypassed}</div><div className="text-xs text-slate-500">Bypassées</div></CardContent></Card>
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between bg-slate-900/50 p-4 rounded-lg border border-slate-800">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <Input
              placeholder="Rechercher..."
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
              className="pl-9 w-48 bg-slate-800 border-slate-700 h-9 text-sm"
            />
          </div>
          
          <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(1); }}>
            <SelectTrigger className="w-40 bg-slate-800 border-slate-700 h-9">
              <Filter className="w-3 h-3 mr-2 text-slate-400" />
              <SelectValue placeholder="Statut" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous statuts</SelectItem>
              <SelectItem value="UNTESTED">Non scanné</SelectItem>
              <SelectItem value="SHOULD_COMPRESS">À compresser</SelectItem>
              <SelectItem value="COMPRESSING">En cours</SelectItem>
              <SelectItem value="SIZE_OK">Taille OK</SelectItem>
              <SelectItem value="BYPASSED">Bypassé</SelectItem>
              <SelectItem value="FORCE_COMPRESS">Forcée</SelectItem>
              <SelectItem value="ERROR">Erreur</SelectItem>
            </SelectContent>
          </Select>

          <Select value={codecFilter} onValueChange={(v) => { setCodecFilter(v); setPage(1); }}>
            <SelectTrigger className="w-32 bg-slate-800 border-slate-700 h-9">
              <SelectValue placeholder="Codec" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous codecs</SelectItem>
              <SelectItem value="h264">H.264</SelectItem>
              <SelectItem value="hevc">HEVC (H.265)</SelectItem>
              <SelectItem value="mpeg4">MPEG-4</SelectItem>
            </SelectContent>
          </Select>

          <Select value={compressedFilter} onValueChange={(v) => { setCompressedFilter(v); setPage(1); }}>
            <SelectTrigger className="w-36 bg-slate-800 border-slate-700 h-9">
              <SelectValue placeholder="Déjà compressé" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tout</SelectItem>
              <SelectItem value="true">Oui (Par Pouille)</SelectItem>
              <SelectItem value="false">Non</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {selectedVideos.size > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-sm text-slate-400 mr-2">{selectedVideos.size} sélectionnée(s)</span>
            <Button variant="outline" size="sm" onClick={() => setIsBypassDialogOpen(true)} className="gap-2 h-9">
              <Ban className="w-4 h-4" /> Exclure
            </Button>
            <Button variant="outline" size="sm" onClick={() => handleActionAndRefresh(() => onSetOverrideBulk([...selectedVideos], 'FORCE_COMPRESS').then(() => setSelectedVideos(new Set())))} className="gap-2 h-9">
              <CheckCircle className="w-4 h-4" /> Réinclure
            </Button>
          </div>
        )}
      </div>

      {/* Table */}
      <Card className="bg-slate-900 border-slate-800">
        <CardContent className="p-0">
          <div className="overflow-x-auto min-h-[400px]">
            <Table>
              <TableHeader>
                <TableRow className="border-slate-800 hover:bg-transparent">
                  <TableHead className="w-12">
                    <Checkbox 
                      checked={serverVideos.length > 0 && serverVideos.every(v => selectedVideos.has(v.id))}
                      onCheckedChange={toggleSelectAll}
                    />
                  </TableHead>
                  <TableHead onClick={() => handleSort('filename')} className="cursor-pointer hover:bg-slate-800/50">
                    <div className="flex items-center">Vidéo <SortIcon field="filename" /></div>
                  </TableHead>
                  <TableHead onClick={() => handleSort('status')} className="cursor-pointer hover:bg-slate-800/50">
                    <div className="flex items-center">Statut <SortIcon field="status" /></div>
                  </TableHead>
                  <TableHead onClick={() => handleSort('originalSizeBytes')} className="cursor-pointer hover:bg-slate-800/50">
                    <div className="flex items-center">Taille <SortIcon field="originalSizeBytes" /></div>
                  </TableHead>
                  <TableHead onClick={() => handleSort('duration')} className="cursor-pointer hover:bg-slate-800/50">
                    <div className="flex items-center">Durée <SortIcon field="duration" /></div>
                  </TableHead>
                  <TableHead>Résolution</TableHead>
                  <TableHead>Profil</TableHead>
                  <TableHead className="w-12"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow><TableCell colSpan={8} className="text-center py-12 text-slate-500"><Loader2 className="w-8 h-8 animate-spin mx-auto mb-2" />Chargement...</TableCell></TableRow>
                ) : serverVideos.length === 0 ? (
                  <TableRow><TableCell colSpan={8} className="text-center py-12 text-slate-500"><Film className="w-8 h-8 mx-auto mb-2 opacity-50" />Aucune vidéo trouvée</TableCell></TableRow>
                ) : (
                  serverVideos.map((video) => (
                    <TableRow key={video.id} className="border-slate-800 hover:bg-slate-800/50">
                      <TableCell>
                        <Checkbox checked={selectedVideos.has(video.id)} onCheckedChange={() => toggleSelectVideo(video.id)} />
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 bg-slate-800 rounded-lg flex items-center justify-center flex-shrink-0">
                            <Film className="w-5 h-5 text-slate-400" />
                          </div>
                          <div className="min-w-0">
                            <p className="font-medium text-white truncate max-w-sm" title={video.filename}>{video.filename}</p>
                            <p className="text-xs text-slate-500">
                              {video.videoCodec?.toUpperCase() || 'Inconnu'} • {video.seriesTitle ? `${video.seriesTitle}${video.season != null ? ` S${video.season}` : ''}${video.episode != null ? `E${video.episode}` : ''}` : 'Film'}
                            </p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>{getStatusBadge(video.status, video.bypassReason)}</TableCell>
                      <TableCell>
                        <div className="text-sm text-white">{formatSize(video.originalSizeBytes)}</div>
                        {video.compressedSizeBytes && (
                          <div className="text-xs text-green-400">→ {formatSize(video.compressedSizeBytes)}</div>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1 text-sm text-slate-300">
                          <Clock className="w-4 h-4 text-slate-500" />
                          {formatDuration(video.duration)}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1 text-sm text-slate-300">
                          <Monitor className="w-4 h-4 text-slate-500" />
                          {video.width ? `${video.width}x${video.height}` : '-'}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="text-sm text-slate-400">
                          {video.matchedProfileId ? (
                            <Badge variant="secondary" className="bg-slate-800">{getProfileName(video.matchedProfileId)}</Badge>
                          ) : '-'}
                        </div>
                      </TableCell>
                      <TableCell>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="text-slate-400"><MoreHorizontal className="w-4 h-4" /></Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="bg-slate-800 border-slate-700">
                            {video.status === 'ERROR' && (
                              <DropdownMenuItem onClick={() => handleActionAndRefresh(() => onRetryVideo(video.id))}>
                                <RotateCcw className="w-4 h-4 mr-2" /> Réessayer
                              </DropdownMenuItem>
                            )}
                            {video.compressedSizeBytes && video.status === 'SIZE_OK' && (
                              <DropdownMenuItem onClick={() => handleActionAndRefresh(() => onRestoreVideo(video.id))}>
                                <Undo2 className="w-4 h-4 mr-2" /> Restaurer la sauvegarde
                              </DropdownMenuItem>
                            )}
                            {(video.status === 'SHOULD_COMPRESS' || video.status === 'UNTESTED') && (
                              <DropdownMenuItem onClick={() => handleActionAndRefresh(() => onSetOverride(video.id, 'FORCE_COMPRESS'))}>
                                <Play className="w-4 h-4 mr-2" /> Forcer l'encodage
                              </DropdownMenuItem>
                            )}
                            {video.status !== 'BYPASSED' ? (
                              <DropdownMenuItem onClick={() => handleActionAndRefresh(() => onSetOverride(video.id, 'BYPASSED'))}>
                                <Ban className="w-4 h-4 mr-2" /> Exclure
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem onClick={() => handleActionAndRefresh(() => onSetOverride(video.id, 'FORCE_COMPRESS'))}>
                                <CheckCircle className="w-4 h-4 mr-2" /> Réinclure
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem 
                              onClick={() => handleActionAndRefresh(() => onDeleteVideo(video.id))}
                              className="text-red-400 focus:text-red-300"
                            >
                              <Trash2 className="w-4 h-4 mr-2" /> Supprimer
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          
          {/* Pagination Controls */}
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-800 bg-slate-900/50">
            <div className="text-sm text-slate-400">
              Affichage de {totalVideos === 0 ? 0 : (page - 1) * limit + 1} à {Math.min(page * limit, totalVideos)} sur {totalVideos}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}>
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <span className="text-sm text-slate-300 mx-2">Page {page} / {totalPages}</span>
              <Button variant="outline" size="sm" onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page >= totalPages}>
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Dialogue Exclusion */}
      <Dialog open={isBypassDialogOpen} onOpenChange={setIsBypassDialogOpen}>
        <DialogContent className="bg-slate-900 border-slate-800">
          <DialogHeader><DialogTitle className="text-white">Exclure {selectedVideos.size} vidéo(s)</DialogTitle></DialogHeader>
          <div className="py-4">
            <Label htmlFor="bypass-reason">Raison (optionnelle)</Label>
            <Input
              id="bypass-reason"
              value={bypassReason}
              onChange={(e) => setBypassReason(e.target.value)}
              placeholder="ex: Qualité déjà optimale"
              className="bg-slate-800 border-slate-700 mt-2"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsBypassDialogOpen(false)}>Annuler</Button>
            <Button onClick={() => handleActionAndRefresh(async () => { await onSetOverrideBulk([...selectedVideos], 'BYPASSED', bypassReason || undefined); setIsBypassDialogOpen(false); setSelectedVideos(new Set()); setBypassReason(''); })} variant="secondary">
              <Ban className="w-4 h-4 mr-2" /> Confirmer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}