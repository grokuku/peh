import { useState, useMemo } from 'react';
import { 
  ArrowLeft, 
  Film, 
  Clock, 
  Monitor, 
  CheckCircle, 
  XCircle, 
  AlertCircle,
  Loader2,
  Ban,
  Play,
  Search,
  Filter,
  MoreHorizontal,
  Settings
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { Library, CompressionProfile, Video, VideoStatus } from '@/types';

interface LibraryDetailProps {
  library: Library;
  videos: Video[];
  profiles: CompressionProfile[];
  onBack: () => void;
  onSetBypass: (videoIds: string[], bypass: boolean, reason?: string) => void;
  onCompress: (videoId: string) => void;
}

type FilterStatus = 'all' | 'pending' | 'compressed' | 'bypassed' | 'compressing';

export function LibraryDetail({ 
  library, 
  videos, 
  profiles, 
  onBack, 
  onSetBypass, 
  onCompress 
}: LibraryDetailProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('all');
  const [selectedVideos, setSelectedVideos] = useState<Set<string>>(new Set());
  const [isBypassDialogOpen, setIsBypassDialogOpen] = useState(false);
  const [bypassReason, setBypassReason] = useState('');

  const filteredVideos = useMemo(() => {
    return videos.filter(video => {
      const matchesSearch = video.filename.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesStatus = statusFilter === 'all' || video.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [videos, searchQuery, statusFilter]);

  const stats = useMemo(() => {
    const total = videos.length;
    const pending = videos.filter(v => v.status === 'pending' && v.needsCompression).length;
    const compressed = videos.filter(v => v.status === 'compressed').length;
    const bypassed = videos.filter(v => v.status === 'bypassed').length;
    const compressing = videos.filter(v => v.status === 'compressing').length;
    const totalSize = videos.reduce((acc, v) => acc + v.size, 0);
    return { total, pending, compressed, bypassed, compressing, totalSize };
  }, [videos]);

  const formatSize = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const formatDuration = (seconds: number) => {
    const hours = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    if (hours > 0) return `${hours}h ${mins}m`;
    if (mins > 0) return `${mins}m ${secs}s`;
    return `${secs}s`;
  };

  const getStatusBadge = (status: VideoStatus, needsCompression: boolean) => {
    switch (status) {
      case 'pending':
        return needsCompression ? (
          <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/30">
            <AlertCircle className="w-3 h-3 mr-1" />
            À compresser
          </Badge>
        ) : (
          <Badge className="bg-slate-500/20 text-slate-400 border-slate-500/30">
            <CheckCircle className="w-3 h-3 mr-1" />
            OK
          </Badge>
        );
      case 'compressed':
        return (
          <Badge className="bg-green-500/20 text-green-400 border-green-500/30">
            <CheckCircle className="w-3 h-3 mr-1" />
            Compressée
          </Badge>
        );
      case 'bypassed':
        return (
          <Badge className="bg-slate-500/20 text-slate-400 border-slate-500/30">
            <Ban className="w-3 h-3 mr-1" />
            Bypassée
          </Badge>
        );
      case 'compressing':
        return (
          <Badge className="bg-blue-500/20 text-blue-400 border-blue-500/30">
            <Loader2 className="w-3 h-3 mr-1 animate-spin" />
            En cours
          </Badge>
        );
      case 'error':
        return (
          <Badge className="bg-red-500/20 text-red-400 border-red-500/30">
            <XCircle className="w-3 h-3 mr-1" />
            Erreur
          </Badge>
        );
      default:
        return null;
    }
  };

  const toggleSelectAll = () => {
    if (selectedVideos.size === filteredVideos.length) {
      setSelectedVideos(new Set());
    } else {
      setSelectedVideos(new Set(filteredVideos.map(v => v.id)));
    }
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

  const handleBypassSelected = () => {
    onSetBypass(Array.from(selectedVideos), true, bypassReason);
    setSelectedVideos(new Set());
    setBypassReason('');
    setIsBypassDialogOpen(false);
  };

  const handleUnbypassSelected = () => {
    onSetBypass(Array.from(selectedVideos), false);
    setSelectedVideos(new Set());
  };

  const getProfileName = (profileId?: string) => {
    if (!profileId) return '-';
    const profile = profiles.find(p => p.id === profileId);
    return profile ? profile.name : 'Profil inconnu';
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
          <p className="text-slate-400 text-sm">{library.path}</p>
        </div>
        <Button 
          variant="outline" 
          className="gap-2"
          onClick={() => {}}
        >
          <Settings className="w-4 h-4" />
          Configurer
        </Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <Card className="bg-slate-900 border-slate-800">
          <CardContent className="pt-4">
            <div className="text-2xl font-bold text-white">{stats.total}</div>
            <div className="text-xs text-slate-500">Total vidéos</div>
          </CardContent>
        </Card>
        <Card className="bg-slate-900 border-slate-800">
          <CardContent className="pt-4">
            <div className="text-2xl font-bold text-amber-400">{stats.pending}</div>
            <div className="text-xs text-slate-500">En attente</div>
          </CardContent>
        </Card>
        <Card className="bg-slate-900 border-slate-800">
          <CardContent className="pt-4">
            <div className="text-2xl font-bold text-blue-400">{stats.compressing}</div>
            <div className="text-xs text-slate-500">En cours</div>
          </CardContent>
        </Card>
        <Card className="bg-slate-900 border-slate-800">
          <CardContent className="pt-4">
            <div className="text-2xl font-bold text-green-400">{stats.compressed}</div>
            <div className="text-xs text-slate-500">Compressées</div>
          </CardContent>
        </Card>
        <Card className="bg-slate-900 border-slate-800">
          <CardContent className="pt-4">
            <div className="text-2xl font-bold text-slate-400">{stats.bypassed}</div>
            <div className="text-xs text-slate-500">Bypassées</div>
          </CardContent>
        </Card>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
        <div className="flex items-center gap-4">
          {/* Search */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <Input
              placeholder="Rechercher une vidéo..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10 w-64 bg-slate-800 border-slate-700"
            />
          </div>
          
          {/* Filter */}
          <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as FilterStatus)}>
            <SelectTrigger className="w-40 bg-slate-800 border-slate-700">
              <Filter className="w-4 h-4 mr-2" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les statuts</SelectItem>
              <SelectItem value="pending">En attente</SelectItem>
              <SelectItem value="compressing">En cours</SelectItem>
              <SelectItem value="compressed">Compressées</SelectItem>
              <SelectItem value="bypassed">Bypassées</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Actions de sélection */}
        {selectedVideos.size > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-sm text-slate-400">{selectedVideos.size} sélectionnée(s)</span>
            <Button 
              variant="outline" 
              size="sm"
              onClick={() => setIsBypassDialogOpen(true)}
              className="gap-2"
            >
              <Ban className="w-4 h-4" />
              Bypass
            </Button>
            <Button 
              variant="outline" 
              size="sm"
              onClick={handleUnbypassSelected}
              className="gap-2"
            >
              <CheckCircle className="w-4 h-4" />
              Annuler bypass
            </Button>
          </div>
        )}
      </div>

      {/* Table */}
      <Card className="bg-slate-900 border-slate-800">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-slate-800 hover:bg-transparent">
                  <TableHead className="w-12">
                    <Checkbox 
                      checked={selectedVideos.size === filteredVideos.length && filteredVideos.length > 0}
                      onCheckedChange={toggleSelectAll}
                    />
                  </TableHead>
                  <TableHead>Vidéo</TableHead>
                  <TableHead>Statut</TableHead>
                  <TableHead>Taille</TableHead>
                  <TableHead>Durée</TableHead>
                  <TableHead>Résolution</TableHead>
                  <TableHead>Profil</TableHead>
                  <TableHead className="w-12"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredVideos.map((video) => (
                  <TableRow key={video.id} className="border-slate-800 hover:bg-slate-800/50">
                    <TableCell>
                      <Checkbox 
                        checked={selectedVideos.has(video.id)}
                        onCheckedChange={() => toggleSelectVideo(video.id)}
                      />
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-slate-800 rounded-lg flex items-center justify-center flex-shrink-0">
                          <Film className="w-5 h-5 text-slate-400" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-medium text-white truncate max-w-xs" title={video.filename}>
                            {video.filename}
                          </p>
                          <p className="text-xs text-slate-500">{video.codec.toUpperCase()} • {video.fps}fps</p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      {getStatusBadge(video.status, video.needsCompression)}
                      {video.bypassReason && (
                        <p className="text-xs text-slate-500 mt-1">{video.bypassReason}</p>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="text-sm text-white">{formatSize(video.size)}</div>
                      {video.compressedSize && (
                        <div className="text-xs text-green-400">
                          → {formatSize(video.compressedSize)}
                        </div>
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
                        {video.width}x{video.height}
                      </div>
                    </TableCell>
                    <TableCell>
                      {video.matchedProfileId ? (
                        <Badge variant="secondary" className="bg-blue-500/20 text-blue-400">
                          {getProfileName(video.matchedProfileId)}
                        </Badge>
                      ) : (
                        <span className="text-slate-500">-</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="text-slate-400">
                            <MoreHorizontal className="w-4 h-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="bg-slate-800 border-slate-700">
                          {video.status === 'pending' && video.needsCompression && (
                            <DropdownMenuItem onClick={() => onCompress(video.id)}>
                              <Play className="w-4 h-4 mr-2" />
                              Compresser maintenant
                            </DropdownMenuItem>
                          )}
                          {video.status !== 'bypassed' ? (
                            <DropdownMenuItem onClick={() => onSetBypass([video.id], true, 'Bypass manuel')}>
                              <Ban className="w-4 h-4 mr-2" />
                              Exclure (bypass)
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem onClick={() => onSetBypass([video.id], false)}>
                              <CheckCircle className="w-4 h-4 mr-2" />
                              Annuler le bypass
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          
          {filteredVideos.length === 0 && (
            <div className="text-center py-12">
              <Film className="w-12 h-12 text-slate-600 mx-auto mb-4" />
              <p className="text-slate-400">Aucune vidéo trouvée</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Dialog Bypass */}
      <Dialog open={isBypassDialogOpen} onOpenChange={setIsBypassDialogOpen}>
        <DialogContent className="bg-slate-900 border-slate-800">
          <DialogHeader>
            <DialogTitle className="text-white">
              Exclure {selectedVideos.size} vidéo(s) de la compression
            </DialogTitle>
          </DialogHeader>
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
            <Button variant="outline" onClick={() => setIsBypassDialogOpen(false)}>
              Annuler
            </Button>
            <Button onClick={handleBypassSelected} variant="secondary">
              <Ban className="w-4 h-4 mr-2" />
              Confirmer l'exclusion
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
