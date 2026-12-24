import { useState, useEffect, useCallback } from 'react';
import {
  ArrowLeft, Film, Clock, Monitor, CheckCircle, XCircle, AlertCircle,
  Loader2, Ban, Play, Search, Filter, MoreHorizontal,
  ArrowUpDown, ArrowUp, ArrowDown, ChevronLeft, ChevronRight,
  RotateCcw, Undo2, Trash2, RefreshCw, Home, Zap, Info
} from '@/components/icons';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { toast } from '@/lib/toast';
import { confirmAction, promptAction } from '@/lib/modal';
import { formatSize, formatBitrate, formatDuration } from '@/lib/utils';
import { useListSelection } from '@/hooks/useListSelection';
import type { Library, CompressionProfile } from '@/types';

interface LibraryDetailProps {
  library: Library;
  profiles: CompressionProfile[];
  onBack: () => void;
  onScanLibrary: (id: string) => void;
  onForceScanLibrary: (id: string) => void;
  onDeleteLibrary: (id: string) => void;
  onSetOverride: (videoId: string, status: 'BYPASSED' | 'FORCE_COMPRESS', reason?: string) => Promise<void>;
  onSetOverrideBulk: (videoIds: string[], status: 'BYPASSED' | 'FORCE_COMPRESS', reason?: string) => Promise<any>;
  onDeleteVideo: (videoId: string) => Promise<void>;
  onRetryVideo: (videoId: string) => Promise<void>;
  onRestoreVideo: (videoId: string) => Promise<void>;
}

interface VideoDetailsResponse {
  video: any;
  profile: any | null;
  compressions: any[];
  errors: any[];
  jobState: string | null;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function gainPercent(original: string | number, compressed: string | number | null): number | null {
  if (compressed == null) return null;
  const o = Number(original);
  const c = Number(compressed);
  if (!o || isNaN(o) || isNaN(c)) return null;
  return Math.round(((o - c) / o) * 1000) / 10;
}

export function LibraryDetail({
  library,
  profiles,
  onBack,
  onScanLibrary,
  onForceScanLibrary,
  onDeleteLibrary,
  onSetOverride,
  onSetOverrideBulk,
  onDeleteVideo,
  onRetryVideo,
  onRestoreVideo
}: LibraryDetailProps) {
  // Data State
  const [serverVideos, setServerVideos] = useState<any[]>([]);
  const [stats, setStats] = useState({
    total: 0, pending: 0, compressed: 0, noProfile: 0, bypassed: 0, compressing: 0,
    errors: 0, totalSize: 0, compressedSize: 0, spaceSaved: 0,
  });
  const [isLoading, setIsLoading] = useState(false);

  // Pagination & Sort State
  const [page, setPage] = useState(1);
  const limit = 50;
  const [totalVideos, setTotalVideos] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [sortBy, setSortBy] = useState('filename');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  // Filters State
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [codecFilter, setCodecFilter] = useState('all');
  const [compressedFilter, setCompressedFilter] = useState('all');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Selection State (desktop-style: click / Ctrl+click / Shift+click / Ctrl+Shift+click)
  const selection = useListSelection(serverVideos.map((v) => v.id));

  // Scan progress tracking
  const [scanRequested, setScanRequested] = useState(false);
  const [scanProgress, setScanProgress] = useState<{ state: string; progress: number } | null>(null);

  // Details modal
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [details, setDetails] = useState<VideoDetailsResponse | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);

  const fetchStats = useCallback(async () => {
    try {
      const data = await api.get<{
        total: number;
        SHOULD_COMPRESS: number;
        UNTESTED: number;
        FORCE_COMPRESS: number;
        SIZE_OK: number;
        NO_PROFILE: number;
        BYPASSED: number;
        COMPRESSING: number;
        ERROR: number;
        totalSize: number;
        compressedSize?: number;
        spaceSaved?: number;
      }>(`/api/libraries/${library.id}/stats`);
      setStats({
        total: data.total,
        pending: data.SHOULD_COMPRESS + data.UNTESTED + data.FORCE_COMPRESS,
        compressed: data.SIZE_OK || 0,
        noProfile: data.NO_PROFILE || 0,
        bypassed: data.BYPASSED,
        compressing: data.COMPRESSING,
        errors: data.ERROR || 0,
        totalSize: data.totalSize,
        compressedSize: data.compressedSize || 0,
        spaceSaved: data.spaceSaved || 0,
      });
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
        ...(statusFilter === 'all' && { excludeStatus: 'BYPASSED' }),
        ...(codecFilter !== 'all' && { codec: codecFilter }),
        ...(compressedFilter !== 'all' && { isCompressed: compressedFilter })
      });

      const data = await api.get<{
        data: any[];
        total: number;
        totalPages: number;
      }>(`/api/libraries/${library.id}/videos?${queryParams}`);
      setServerVideos(data.data);
      setTotalVideos(data.total);
      setTotalPages(data.totalPages);
    } catch (e) {
      console.error('Failed to fetch videos', e);
    } finally {
      setIsLoading(false);
    }
  }, [library.id, page, limit, sortBy, sortOrder, debouncedSearch, statusFilter, codecFilter, compressedFilter]);

  useEffect(() => { fetchStats(); }, [fetchStats]);
  useEffect(() => { fetchVideos(); }, [fetchVideos]);
  useEffect(() => {
    const interval = setInterval(fetchStats, 10000);
    return () => clearInterval(interval);
  }, [fetchStats]);

  // Poll scan progress for this library
  useEffect(() => {
    if (!scanRequested && !scanProgress) return;
    const checkScan = async () => {
      try {
        const data = await api.get<{ libraryId: string; state: string; progress: number }[]>('/api/scans/active');
        const found = data.find(s => s.libraryId === library.id);
        if (found) {
          setScanProgress(found);
        } else if (scanRequested) {
          setScanRequested(false);
          setScanProgress(null);
          fetchStats();
          fetchVideos();
        }
      } catch {}
    };
    checkScan();
    const interval = setInterval(checkScan, 3000);
    return () => clearInterval(interval);
  }, [scanRequested, scanProgress, library.id, fetchStats, fetchVideos]);

  const handleSort = (field: string) => {
    if (sortBy === field) setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    else {
      setSortBy(field);
      setSortOrder('asc');
    }
    setPage(1);
  };

  const SortIcon = ({ field }: { field: string }) => {
    if (sortBy !== field) return <ArrowUpDown className="w-3 h-3 ml-1 text-app-text-faint" />;
    return sortOrder === 'asc'
      ? <ArrowUp className="w-3 h-3 ml-1 text-primary" />
      : <ArrowDown className="w-3 h-3 ml-1 text-primary" />;
  };

  const getStatusBadge = (status: string, bypassReason?: string | null, encodeError?: string | null) => {
    const title = encodeError || bypassReason || undefined;
    const cls = 'text-[10px] px-1.5 py-0 h-auto font-medium';
    switch (status) {
      case 'UNTESTED':
        return <Badge title={title} className={`${cls} bg-muted/50 text-app-text-muted border-app-border-light`}>En attente scan</Badge>;
      case 'SIZE_OK':
        return <Badge title={title} className={`${cls} bg-app-success/20 text-app-success border-app-success/30`}><CheckCircle className="w-3 h-3 mr-1" />Taille OK</Badge>;
      case 'NO_PROFILE':
        return <Badge title={title} className={`${cls} bg-muted/50 text-app-text-muted border-app-border-light`}><Info className="w-3 h-3 mr-1" />Aucun profil</Badge>;
      case 'SHOULD_COMPRESS':
        return <Badge title={title} className={`${cls} bg-app-warning/20 text-app-warning border-app-warning/30`}><AlertCircle className="w-3 h-3 mr-1" />À compresser</Badge>;
      case 'COMPRESSING':
        return <Badge title={title} className={`${cls} bg-primary/20 text-primary border-primary/30`}><Loader2 className="w-3 h-3 mr-1 animate-spin" />En cours</Badge>;
      case 'BYPASSED':
        return <Badge title={title} className={`${cls} bg-muted/50 text-app-text-muted border-app-border-light`}><Ban className="w-3 h-3 mr-1" />Bypassée</Badge>;
      case 'FORCE_COMPRESS':
        return <Badge title={title} className={`${cls} bg-app-purple/20 text-app-purple border-app-purple/30`}>Forcée</Badge>;
      case 'ERROR':
        return <Badge title={title} className={`${cls} bg-app-error/20 text-app-error border-app-error/30`}><XCircle className="w-3 h-3 mr-1" />Erreur</Badge>;
      default:
        return <Badge variant="outline" className={cls}>{status}</Badge>;
    }
  };

  const getProfileName = (profileId?: string | null) => {
    if (!profileId) return '-';
    const profile = profiles.find(p => p.id === profileId);
    return profile ? profile.name : 'Profil inconnu';
  };

  const handleActionAndRefresh = async (action: () => Promise<void> | void) => {
    await action();
    await Promise.all([fetchVideos(), fetchStats()]);
  };

  const matchLibrary = async () => {
    try {
      await api.post(`/api/libraries/${library.id}/match`);
      setScanRequested(true);
      toast.info('Recalcul des profils en file d’attente');
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : 'Erreur lors du recalcul des profils');
    }
  };

  const handleBypassClick = async () => {
    const ids = selection.selectedIds;
    if (ids.length === 0) return;
    const reason = await promptAction(
      `Exclure ${ids.length} vidéo(s)`,
      'Raison (optionnelle)',
      { placeholder: 'ex: Qualité déjà optimale', okText: 'Exclure' },
    );
    if (reason === null) return;
    await handleActionAndRefresh(async () => {
      await onSetOverrideBulk(ids, 'BYPASSED', reason || undefined);
      selection.clearSelection();
    });
  };

  const handleForceBulk = async () => {
    const ids = selection.selectedIds;
    if (ids.length === 0) return;
    await handleActionAndRefresh(async () => {
      await onSetOverrideBulk(ids, 'FORCE_COMPRESS');
      selection.clearSelection();
    });
  };

  const handleDeleteLibraryClick = async () => {
    const ok = await confirmAction({
      title: 'Supprimer la bibliothèque',
      description: `Voulez-vous vraiment supprimer « ${library.name} » ? Les vidéos référencées seront également supprimées de la base de données.`,
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    onDeleteLibrary(library.id);
    onBack();
  };

  const handleDeleteVideoClick = async (videoId: string) => {
    const ok = await confirmAction({
      title: 'Supprimer la vidéo',
      description: 'Voulez-vous vraiment supprimer cette vidéo de la base de données ? Le fichier sur le disque ne sera pas affecté.',
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (ok) await handleActionAndRefresh(() => onDeleteVideo(videoId));
  };

  const openDetails = async (videoId: string) => {
    setDetailsId(videoId);
    setDetails(null);
    setDetailsLoading(true);
    try {
      const res = await api.get<VideoDetailsResponse>(`/api/videos/${videoId}/details`);
      setDetails(res);
    } catch (err) {
      toast.error('Impossible de charger les détails de la vidéo');
      setDetailsId(null);
    } finally {
      setDetailsLoading(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-xs text-app-text-muted">
        <Link to="/libraries" className="hover:text-app-text-secondary transition-colors flex items-center gap-1" aria-label="Retour aux bibliothèques">
          <Home className="w-3 h-3" /> Bibliothèques
        </Link>
        <ChevronRight className="w-3 h-3" />
        <span className="text-app-text-secondary truncate">{library.name}</span>
      </div>

      {/* Header */}
      <div className="flex items-center gap-3">
        <Button variant="outline" size="icon" onClick={onBack} aria-label="Retour" className="h-8 w-8">
          <ArrowLeft className="w-4 h-4" />
        </Button>
        <div className="flex-1 min-w-0">
          <h2 className="text-xl font-bold text-app-text truncate">{library.name}</h2>
          <p className="text-app-text-muted text-xs truncate">
            {library.path} • {formatSize(stats.totalSize)}
            {stats.spaceSaved > 0 && <> • économisé {formatSize(stats.spaceSaved)}</>}
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="icon" onClick={() => { setScanRequested(true); onScanLibrary(library.id); }} title="Scanner" aria-label="Scanner la bibliothèque">
              <RefreshCw className={`w-4 h-4 ${scanRequested || scanProgress ? 'animate-spin' : ''}`} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="bg-muted border-app-border-light">
            <DropdownMenuItem onClick={() => { setScanRequested(true); onForceScanLibrary(library.id); }}>
              <Zap className="w-4 h-4 mr-2" />
              Scan forcé
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          variant="outline"
          size="sm"
          onClick={matchLibrary}
          className="gap-1 text-xs h-8"
          title="Re-calculer les profils"
          aria-label="Re-calculer les profils de compression"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Profils
        </Button>
        <Button
          variant="outline"
          size="icon"
          onClick={handleDeleteLibraryClick}
          className="text-app-error hover:text-app-error/80 h-8 w-8"
          title="Supprimer"
          aria-label="Supprimer la bibliothèque"
        >
          <Trash2 className="w-4 h-4" />
        </Button>
      </div>

      {/* Scan progress banner */}
      {(scanRequested || scanProgress) && (
        <div className="bg-primary/10 border border-primary/20 rounded-lg p-3">
          <div className="flex items-center gap-2 mb-1.5">
            <RefreshCw className="w-3.5 h-3.5 text-primary animate-spin" />
            <span className="text-xs text-primary font-medium">
              {scanProgress
                ? (scanProgress.state === 'scanning' ? 'Scan en cours...' : 'Scan en attente...')
                : 'Scan demandé...'}
            </span>
            {scanProgress && scanProgress.progress > 0 && (
              <span className="text-xs text-primary/80 ml-auto">{scanProgress.progress}%</span>
            )}
          </div>
          <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-primary to-primary/70 rounded-full transition-all duration-500"
              style={{ width: `${Math.max(scanProgress?.progress || 0, 5)}%` }}
            />
          </div>
        </div>
      )}

      {/* Compact stats bar */}
      <div className="grid grid-cols-3 md:grid-cols-7 gap-2">
        {[
          { label: 'Total', value: stats.total, cls: 'text-app-text' },
          { label: 'En attente', value: stats.pending, cls: 'text-app-warning' },
          { label: 'En cours', value: stats.compressing, cls: 'text-primary' },
          { label: 'Taille OK', value: stats.compressed, cls: 'text-app-success' },
          { label: 'Aucun profil', value: stats.noProfile, cls: 'text-app-text-muted' },
          { label: 'Exclues', value: stats.bypassed, cls: 'text-app-text-muted' },
          { label: 'Erreurs', value: stats.errors, cls: 'text-app-error' },
        ].map((s) => (
          <div key={s.label} className="bg-app-surface border border-app-border rounded-md px-2 py-1.5">
            <div className={`text-lg font-bold leading-tight ${s.cls}`}>{s.value}</div>
            <div className="text-[10px] text-app-text-muted truncate">{s.label}</div>
          </div>
        ))}
      </div>

      {/* Compact filters toolbar */}
      <div className="flex flex-col sm:flex-row gap-2 items-start sm:items-center justify-between bg-app-surface/50 p-2 rounded-md border border-app-border">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-app-text-muted/80" />
            <Input
              placeholder="Rechercher..."
              aria-label="Rechercher une vidéo"
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
              className="pl-7 w-44 bg-muted border-app-border-light h-8 text-xs"
            />
          </div>

          <label className="text-[10px] text-app-text-muted flex items-center gap-1">
            <Filter className="w-3 h-3" />
            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setPage(1); selection.clearSelection(); }}
              className="bg-muted border border-app-border-light rounded px-1.5 py-1 text-xs text-app-text"
            >
              <option value="all">Tous statuts</option>
              <option value="UNTESTED">Non scanné</option>
              <option value="SHOULD_COMPRESS">À compresser</option>
              <option value="COMPRESSING">En cours</option>
              <option value="SIZE_OK">Taille OK</option>
              <option value="NO_PROFILE">Aucun profil</option>
              <option value="BYPASSED">Bypassé</option>
              <option value="FORCE_COMPRESS">Forcée</option>
              <option value="ERROR">Erreur</option>
            </select>
          </label>

          <select
            value={codecFilter}
            onChange={(e) => { setCodecFilter(e.target.value); setPage(1); selection.clearSelection(); }}
            className="bg-muted border border-app-border-light rounded px-1.5 py-1 text-xs text-app-text"
            aria-label="Filtrer par codec"
          >
            <option value="all">Tous codecs</option>
            <option value="h264">H.264</option>
            <option value="hevc">HEVC (H.265)</option>
            <option value="mpeg4">MPEG-4</option>
          </select>

          <select
            value={compressedFilter}
            onChange={(e) => { setCompressedFilter(e.target.value); setPage(1); selection.clearSelection(); }}
            className="bg-muted border border-app-border-light rounded px-1.5 py-1 text-xs text-app-text"
            aria-label="Filtrer par état de compression"
          >
            <option value="all">Tout</option>
            <option value="true">Déjà compressé</option>
            <option value="false">Non compressé</option>
          </select>
        </div>

        {selection.selectedCount > 0 && (
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-app-text-muted mr-1">{selection.selectedCount} sélectionnée(s)</span>
            <Button variant="outline" size="sm" onClick={handleBypassClick} className="gap-1.5 h-7 px-2 text-xs">
              <Ban className="w-3.5 h-3.5" /> Exclure
            </Button>
            <Button variant="outline" size="sm" onClick={handleForceBulk} className="gap-1.5 h-7 px-2 text-xs">
              <Play className="w-3.5 h-3.5" /> Forcer
            </Button>
          </div>
        )}
      </div>

      {/* Compact table */}
      <Card className="bg-app-surface border-app-border">
        <CardContent className="p-0">
          <div className="overflow-x-auto min-h-[300px]">
            <table className="w-full text-xs">
              <thead className="text-app-text-muted border-b border-app-border">
                <tr>
                  <th className="px-2 py-1.5 w-7">
                    <input
                      type="checkbox"
                      checked={selection.allSelected}
                      onChange={selection.toggleSelectAll}
                      aria-label="Tout sélectionner"
                      className="accent-primary align-middle"
                    />
                  </th>
                  <th onClick={() => handleSort('filename')} className="text-left font-medium px-2 py-1.5 cursor-pointer hover:bg-muted/50">
                    <div className="flex items-center">Vidéo <SortIcon field="filename" /></div>
                  </th>
                  <th onClick={() => handleSort('status')} className="text-left font-medium px-2 py-1.5 cursor-pointer hover:bg-muted/50 whitespace-nowrap">
                    <div className="flex items-center">Statut <SortIcon field="status" /></div>
                  </th>
                  <th onClick={() => handleSort('originalSizeBytes')} className="text-left font-medium px-2 py-1.5 cursor-pointer hover:bg-muted/50 whitespace-nowrap">
                    <div className="flex items-center">Taille <SortIcon field="originalSizeBytes" /></div>
                  </th>
                  <th onClick={() => handleSort('duration')} className="text-left font-medium px-2 py-1.5 cursor-pointer hover:bg-muted/50 whitespace-nowrap">
                    <div className="flex items-center">Durée <SortIcon field="duration" /></div>
                  </th>
                  <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Résolution</th>
                  <th onClick={() => handleSort('bitrate')} className="text-left font-medium px-2 py-1.5 cursor-pointer hover:bg-muted/50 whitespace-nowrap">
                    <div className="flex items-center">Débit <SortIcon field="bitrate" /></div>
                  </th>
                  <th className="text-left font-medium px-2 py-1.5">Profil / Raison</th>
                  <th className="px-2 py-1.5 w-8"></th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr><td colSpan={9} className="text-center py-8 text-app-text-muted"><Loader2 className="w-6 h-6 animate-spin mx-auto mb-1.5" />Chargement...</td></tr>
                ) : serverVideos.length === 0 ? (
                  <tr><td colSpan={9} className="text-center py-8 text-app-text-muted"><Film className="w-6 h-6 mx-auto mb-1.5 opacity-50" />Aucune vidéo trouvée</td></tr>
                ) : (
                  serverVideos.map((video) => {
                    const gain = gainPercent(video.originalSizeBytes, video.compressedSizeBytes);
                    return (
                      <tr key={video.id} className={`border-b border-app-border/40 hover:bg-muted/40 ${selection.isSelected(video.id) ? 'bg-primary/10' : ''}`}>
                        <td className="px-2 py-1 align-top">
                          <input
                            type="checkbox"
                            checked={selection.isSelected(video.id)}
                            onChange={() => {}}
                            onClick={(e) => selection.select(video.id, e)}
                            aria-label={`Sélectionner ${video.filename}`}
                            className="accent-primary align-middle mt-0.5"
                          />
                        </td>
                        <td className="px-2 py-1 max-w-[320px]">
                          <button
                            type="button"
                            onClick={() => openDetails(video.id)}
                            className="block truncate text-app-text hover:text-primary text-left max-w-full"
                            title={video.absolutePath}
                          >
                            {video.filename}
                          </button>
                          <div className="truncate text-[10px] text-app-text-faint">
                            {video.videoCodec?.toUpperCase() || 'Inconnu'}
                            {video.seriesTitle ? ` • ${video.seriesTitle}${video.season != null ? ` S${video.season}` : ''}${video.episode != null ? `E${video.episode}` : ''}` : ''}
                            {video.videoTags ? ` • ${video.videoTags}` : ''}
                          </div>
                        </td>
                        <td className="px-2 py-1 align-top whitespace-nowrap">
                          {getStatusBadge(video.status, video.bypassReason, video.encodeError)}
                          {video.status === 'ERROR' && video.encodeError && (
                            <div className="text-[10px] text-app-error truncate max-w-[180px]" title={video.encodeError}>{video.encodeError}</div>
                          )}
                        </td>
                        <td className="px-2 py-1 align-top whitespace-nowrap text-app-text-secondary">
                          <div>{formatSize(video.originalSizeBytes)}</div>
                          {video.compressedSizeBytes && (
                            <div className="text-[10px] text-app-success">
                              → {formatSize(video.compressedSizeBytes)}{gain != null ? ` (−${gain}%)` : ''}
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-1 align-top whitespace-nowrap text-app-text-secondary">
                          <span className="inline-flex items-center gap-1"><Clock className="w-3 h-3 text-app-text-faint" />{formatDuration(video.duration)}</span>
                        </td>
                        <td className="px-2 py-1 align-top whitespace-nowrap text-app-text-secondary">
                          <span className="inline-flex items-center gap-1"><Monitor className="w-3 h-3 text-app-text-faint" />{video.width ? `${video.width}×${video.height}` : '-'}</span>
                        </td>
                        <td className="px-2 py-1 align-top whitespace-nowrap text-app-text-secondary">{formatBitrate(video.bitrate)}</td>
                        <td className="px-2 py-1 align-top max-w-[320px]">
                          {video.matchedProfileId ? (
                            <Badge variant="secondary" className="bg-muted text-[10px] px-1.5 py-0 h-auto">{getProfileName(video.matchedProfileId)}</Badge>
                          ) : <span className="text-app-text-faint">-</span>}
                          {(video.matchReason || video.bypassReason) && (
                            <div className="truncate text-[10px] text-app-text-muted mt-0.5" title={video.matchReason || video.bypassReason || ''}>
                              {video.matchReason || video.bypassReason}
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-1 align-top">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon" className="text-app-text-muted h-6 w-6" aria-label="Actions sur la vidéo" title="Actions">
                                <MoreHorizontal className="w-3.5 h-3.5" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="bg-muted border-app-border-light">
                              <DropdownMenuItem onClick={() => openDetails(video.id)}>
                                <Info className="w-4 h-4 mr-2" /> Détails / infos compression
                              </DropdownMenuItem>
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
                              {(video.status === 'SHOULD_COMPRESS' || video.status === 'UNTESTED' || video.status === 'SIZE_OK' || video.status === 'NO_PROFILE' || video.status === 'ERROR') && (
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
                                  <Play className="w-4 h-4 mr-2" /> Forcer l'encodage
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onClick={() => handleDeleteVideoClick(video.id)}
                                className="text-app-error focus:text-app-error/80"
                              >
                                <Trash2 className="w-4 h-4 mr-2" /> Supprimer
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between px-3 py-2 border-t border-app-border bg-app-surface/50 text-xs text-app-text-muted">
            <div>
              Affichage de {totalVideos === 0 ? 0 : (page - 1) * limit + 1} à {Math.min(page * limit, totalVideos)} sur {totalVideos}
            </div>
            <div className="flex items-center gap-1.5">
              <Button variant="outline" size="sm" className="h-6 px-2 text-xs" onClick={() => { setPage(p => Math.max(1, p - 1)); selection.clearSelection(); }} disabled={page === 1} aria-label="Page précédente">
                <ChevronLeft className="w-3.5 h-3.5" />
              </Button>
              <span className="text-app-text-secondary mx-1">Page {page} / {totalPages}</span>
              <Button variant="outline" size="sm" className="h-6 px-2 text-xs" onClick={() => { setPage(p => Math.min(totalPages, p + 1)); selection.clearSelection(); }} disabled={page >= totalPages} aria-label="Page suivante">
                <ChevronRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Video details / compression info modal */}
      <Dialog open={detailsId !== null} onOpenChange={(open) => { if (!open) { setDetailsId(null); setDetails(null); } }}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto bg-app-surface border-app-border">
          <DialogHeader>
            <DialogTitle className="text-app-text text-sm break-all">
              {details?.video?.filename ?? serverVideos.find(v => v.id === detailsId)?.filename ?? 'Détails vidéo'}
            </DialogTitle>
          </DialogHeader>
          {detailsLoading ? (
            <div className="py-6 text-center text-app-text-muted text-xs"><Loader2 className="w-5 h-5 animate-spin mx-auto mb-1.5" />Chargement...</div>
          ) : details ? (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                {getStatusBadge(details.video.status, details.video.bypassReason, details.video.encodeError)}
                {details.jobState && (
                  <Badge variant="secondary" className="bg-muted text-[10px] px-1.5 py-0 h-auto">Job : {details.jobState}</Badge>
                )}
                {details.profile && (
                  <Badge variant="secondary" className="bg-primary/20 text-primary text-[10px] px-1.5 py-0 h-auto">{details.profile.name}</Badge>
                )}
                <span className="text-[10px] text-app-text-faint font-mono break-all">{details.video.absolutePath}</span>
              </div>

              {/* Metadata + compression info */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                {[
                  { label: 'Codec', value: details.video.videoCodec?.toUpperCase() || '-' },
                  { label: 'Tags', value: details.video.videoTags || '-' },
                  { label: 'Résolution', value: details.video.width ? `${details.video.width}×${details.video.height}` : '-' },
                  { label: 'Durée', value: formatDuration(details.video.duration) },
                  { label: 'Débit', value: formatBitrate(details.video.bitrate) },
                  { label: 'Taille', value: formatSize(details.video.originalSizeBytes) },
                  { label: 'Taille compressée', value: details.video.compressedSizeBytes ? formatSize(details.video.compressedSizeBytes) : '-' },
                  { label: 'Titre', value: details.video.seriesTitle || '-' },
                ].map((item) => (
                  <div key={item.label} className="bg-muted/40 border border-app-border rounded px-2 py-1.5 min-w-0">
                    <div className="text-[10px] text-app-text-faint">{item.label}</div>
                    <div className="text-app-text-secondary truncate" title={String(item.value)}>{item.value}</div>
                  </div>
                ))}
              </div>

              {details.video.matchReason && (
                <div className="bg-muted/40 border border-app-border rounded px-2 py-1.5">
                  <div className="text-[10px] text-app-text-faint">Raison de la compression</div>
                  <div className="text-app-text-secondary">{details.video.matchReason}</div>
                </div>
              )}
              {details.video.bypassReason && (
                <div className="bg-muted/40 border border-app-border rounded px-2 py-1.5">
                  <div className="text-[10px] text-app-text-faint">Raison d'exclusion</div>
                  <div className="text-app-text-secondary">{details.video.bypassReason}</div>
                </div>
              )}
              {details.video.encodeError && (
                <div className="bg-app-error/10 border border-app-error/30 rounded px-2 py-1.5">
                  <div className="text-[10px] text-app-error">Dernière erreur</div>
                  <div className="text-app-error whitespace-pre-wrap break-words">{details.video.encodeError}</div>
                </div>
              )}

              {/* Compression history for this video */}
              <div>
                <div className="text-[11px] font-medium text-app-text-muted mb-1">Compressions enregistrées ({details.compressions.length})</div>
                {details.compressions.length === 0 ? (
                  <p className="text-app-text-faint text-[11px]">Aucune compression enregistrée pour cette vidéo.</p>
                ) : (
                  <div className="border border-app-border rounded overflow-hidden">
                    <table className="w-full text-[11px]">
                      <thead className="bg-muted/40 text-app-text-muted">
                        <tr>
                          <th className="text-left font-medium px-2 py-1">Date</th>
                          <th className="text-left font-medium px-2 py-1">Profil</th>
                          <th className="text-left font-medium px-2 py-1">Avant → Après</th>
                          <th className="text-left font-medium px-2 py-1">Gain</th>
                          <th className="text-left font-medium px-2 py-1">Débit</th>
                        </tr>
                      </thead>
                      <tbody>
                        {details.compressions.map((c) => (
                          <tr key={c.id} className="border-t border-app-border/40">
                            <td className="px-2 py-1 whitespace-nowrap text-app-text-muted">{formatDate(c.finishedAt)}</td>
                            <td className="px-2 py-1 max-w-[140px] truncate">{c.profileName ?? '-'}</td>
                            <td className="px-2 py-1 whitespace-nowrap">{formatSize(c.originalSizeBytes)} → {formatSize(c.compressedSizeBytes)}</td>
                            <td className="px-2 py-1 whitespace-nowrap text-app-success">{Number(c.gainPercent).toFixed(1)}%</td>
                            <td className="px-2 py-1 whitespace-nowrap">{formatBitrate(c.originalBitrate)} → {formatBitrate(c.compressedBitrate)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Error history for this video */}
              <div>
                <div className="text-[11px] font-medium text-app-text-muted mb-1">Erreurs enregistrées ({details.errors.length})</div>
                {details.errors.length === 0 ? (
                  <p className="text-app-text-faint text-[11px]">Aucune erreur enregistrée pour cette vidéo.</p>
                ) : (
                  <div className="space-y-1.5">
                    {details.errors.map((e) => (
                      <div key={e.id} className="border border-app-border rounded px-2 py-1.5">
                        <div className="flex items-center gap-2 text-[10px] text-app-text-muted">
                          <span>{formatDate(e.createdAt)}</span>
                          <span className="px-1 rounded border border-app-border-light">{e.context}</span>
                          {e.resolvedAt && <span className="text-app-success">relancé</span>}
                        </div>
                        <div className="text-app-error whitespace-pre-wrap break-words">{e.message}</div>
                        {e.details && (
                          <details className="mt-1">
                            <summary className="cursor-pointer text-[10px] text-app-text-muted">Détails / sortie</summary>
                            <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-app-base border border-app-border p-1.5 font-mono text-[10px]">{e.details}</pre>
                          </details>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {details.video.lastEncodeOutput && (
                <details>
                  <summary className="cursor-pointer text-[11px] text-app-text-muted">Dernière sortie d'encodage</summary>
                  <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-app-base border border-app-border p-1.5 font-mono text-[10px]">{details.video.lastEncodeOutput}</pre>
                </details>
              )}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
