import { useState, useEffect, useCallback, Fragment } from 'react';
import {
  Activity,
  Loader2,
  CheckCircle,
  XCircle,
  Clock,
  ListOrdered,
  Film,
  Monitor,
  HardDrive,
  RefreshCw,
  Pause,
  ChevronDown,
  ChevronUp,
  FileText,
  Trash2,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { formatSize } from '@/lib/utils';

interface JobVideo {
  id: string;
  filename: string;
  absolutePath: string;
  originalSizeBytes: string;
  compressedSizeBytes: string | null;
  status: string;
  width: number | null;
  height: number | null;
  videoCodec: string | null;
  libraryId: string;
  library: { name: string };
  lastEncodeOutput: string | null;
  encodeError: string | null;
}

interface Job {
  jobId: string;
  videoId: string;
  state: 'active' | 'waiting' | 'delayed' | 'completed' | 'failed';
  progress: number;
  timestamp: number;
  processedOn: number | null;
  finishedOn: number | null;
  failedReason: string | null;
  video: JobVideo | null;
}

interface JobsData {
  counts: {
    active: number;
    waiting: number;
    delayed: number;
    completed: number;
    failed: number;
  };
  jobs: Job[];
}

const POLL_INTERVAL = 5000; // 5 seconds

export function EncodingMonitor() {
  const [data, setData] = useState<JobsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [paused, setPaused] = useState(false);
  const [filter, setFilter] = useState<'all' | 'active' | 'waiting' | 'completed' | 'failed'>('all');
  const [expandedJob, setExpandedJob] = useState<string | null>(null);

  const fetchJobs = useCallback(async () => {
    try {
      const res = await fetch('/api/jobs');
      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } catch (err) {
      console.error('Failed to fetch jobs:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (paused) return;
    fetchJobs();
    const interval = setInterval(fetchJobs, POLL_INTERVAL);
    return () => clearInterval(interval);
  }, [fetchJobs, paused]);

  const formatTime = (ts: number | null) => {
    if (!ts) return '-';
    return new Date(ts).toLocaleDateString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  };

  const removeJob = useCallback(async (jobId: string) => {
    try {
      const res = await fetch(`/api/jobs/${jobId}`, { method: 'DELETE' });
      if (res.ok) {
        await fetchJobs();
      }
    } catch (err) {
      console.error('Failed to remove job:', err);
    }
  }, [fetchJobs]);

  const clearFailedJobs = useCallback(async () => {
    try {
      const res = await fetch('/api/jobs?state=failed&limit=5000', { method: 'DELETE' });
      if (res.ok) {
        await fetchJobs();
      }
    } catch (err) {
      console.error('Failed to clear failed jobs:', err);
    }
  }, [fetchJobs]);

  const formatDuration = (start: number | null, end: number | null) => {
    if (!start) return '-';
    const diff = ((end || Date.now()) - start) / 1000;
    if (diff < 60) return `${Math.floor(diff)}s`;
    const mins = Math.floor(diff / 60);
    const secs = Math.floor(diff % 60);
    if (mins < 60) return `${mins}m ${secs}s`;
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ${mins % 60}m`;
  };

  const getStateBadge = (state: string) => {
    switch (state) {
      case 'active':
        return <Badge className="bg-blue-500/20 text-blue-400 border-blue-500/30"><Loader2 className="w-3 h-3 mr-1 animate-spin" />En cours</Badge>;
      case 'waiting':
        return <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/30"><Clock className="w-3 h-3 mr-1" />En file</Badge>;
      case 'delayed':
        return <Badge className="bg-purple-500/20 text-purple-400 border-purple-500/30"><Clock className="w-3 h-3 mr-1" />Différé</Badge>;
      case 'completed':
        return <Badge className="bg-green-500/20 text-green-400 border-green-500/30"><CheckCircle className="w-3 h-3 mr-1" />Terminé</Badge>;
      case 'failed':
        return <Badge className="bg-red-500/20 text-red-400 border-red-500/30"><XCircle className="w-3 h-3 mr-1" />Échoué</Badge>;
      default:
        return <Badge variant="outline">{state}</Badge>;
    }
  };

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 text-blue-400 animate-spin" />
      </div>
    );
  }

  const counts = data?.counts || { active: 0, waiting: 0, delayed: 0, completed: 0, failed: 0 };
  const filteredJobs = (data?.jobs || []).filter(j => filter === 'all' || j.state === filter);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-white">Encodage en cours</h2>
          <p className="text-slate-400 mt-1">
            Surveillance des jobs de compression en temps réel
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            onClick={() => { setPaused(!paused); if (paused) fetchJobs(); }}
            className={`border-slate-700 ${paused ? 'text-amber-400' : 'text-slate-400'}`}
            title={paused ? 'Reprendre' : 'Pause'}
          >
            {paused ? <RefreshCw className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
          </Button>
          <Button variant="outline" size="icon" onClick={fetchJobs} className="border-slate-700 text-slate-400">
            <RefreshCw className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {/* Paused indicator */}
      {paused && (
        <div className="flex items-center gap-2 bg-amber-500/10 border border-amber-500/20 text-amber-400 px-4 py-2 rounded-lg text-sm">
          <Pause className="w-4 h-4" />
          Rafraîchissement en pause
        </div>
      )}

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <Card className="bg-slate-900 border-slate-800" onClick={() => setFilter(filter === 'active' ? 'all' : 'active')} >
          <CardContent className="pt-4 cursor-pointer hover:bg-slate-800/50 transition-colors rounded-lg">
            <div className="text-2xl font-bold text-blue-400">{counts.active}</div>
            <div className="text-xs text-slate-500 flex items-center gap-1"><Activity className="w-3 h-3" />En cours</div>
          </CardContent>
        </Card>
        <Card className="bg-slate-900 border-slate-800" onClick={() => setFilter(filter === 'waiting' ? 'all' : 'waiting')}>
          <CardContent className="pt-4 cursor-pointer hover:bg-slate-800/50 transition-colors rounded-lg">
            <div className="text-2xl font-bold text-amber-400">{counts.waiting}</div>
            <div className="text-xs text-slate-500 flex items-center gap-1"><Clock className="w-3 h-3" />En file</div>
          </CardContent>
        </Card>
        <Card className="bg-slate-900 border-slate-800" onClick={() => setFilter(filter === 'completed' ? 'all' : 'completed')}>
          <CardContent className="pt-4 cursor-pointer hover:bg-slate-800/50 transition-colors rounded-lg">
            <div className="text-2xl font-bold text-green-400">{counts.completed}</div>
            <div className="text-xs text-slate-500 flex items-center gap-1"><CheckCircle className="w-3 h-3" />Terminés</div>
          </CardContent>
        </Card>
        <Card className="bg-slate-900 border-slate-800" onClick={() => setFilter(filter === 'failed' ? 'all' : 'failed')}>
          <CardContent className="pt-4 cursor-pointer hover:bg-slate-800/50 transition-colors rounded-lg">
            <div className="text-2xl font-bold text-red-400">{counts.failed}</div>
            <div className="text-xs text-slate-500 flex items-center gap-1"><XCircle className="w-3 h-3" />Échoués</div>
          </CardContent>
        </Card>
        <Card className="bg-slate-900 border-slate-800">
          <CardContent className="pt-4">
            <div className="text-2xl font-bold text-slate-400">{counts.active + counts.waiting + counts.delayed}</div>
            <div className="text-xs text-slate-500 flex items-center gap-1"><ListOrdered className="w-3 h-3" />Total en attente</div>
          </CardContent>
        </Card>
      </div>

      {/* Active filter label */}
      {filter !== 'all' && (
        <div className="flex items-center gap-2 text-sm text-slate-400">
          <span>Filtre : <span className="text-white font-medium">{filter === 'active' ? 'En cours' : filter === 'waiting' ? 'En file' : filter === 'completed' ? 'Terminés' : 'Échoués'}</span></span>
          <Button variant="ghost" size="sm" onClick={() => setFilter('all')} className="text-xs h-6 px-2">
            Effacer
          </Button>
          {filter === 'failed' && counts.failed > 0 && (
            <Button variant="ghost" size="sm" onClick={clearFailedJobs} className="text-xs h-6 px-2 text-red-400 hover:text-red-300">
              <Trash2 className="w-3 h-3 mr-1" />Tout supprimer ({counts.failed})
            </Button>
          )}
        </div>
      )}

      {/* Jobs Table */}
      <div className="bg-slate-900/50 rounded-lg border border-slate-800 overflow-hidden">
        {filteredJobs.length === 0 ? (
          <div className="py-12 text-center">
            <Activity className="w-12 h-12 text-slate-600 mx-auto mb-4" />
            <h3 className="text-lg font-medium text-slate-300 mb-2">
              {filter === 'all' ? 'Aucun job' : `Aucun job ${filter}`}
            </h3>
            <p className="text-sm text-slate-500">
              Les jobs de compression apparaîtront ici lorsqu'ils seront en file.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-900/80">
                  <th className="text-left px-4 py-3 text-slate-400 font-medium">Fichier</th>
                  <th className="text-left px-4 py-3 text-slate-400 font-medium">Bibliothèque</th>
                  <th className="text-left px-4 py-3 text-slate-400 font-medium hidden md:table-cell">Taille</th>
                  <th className="text-left px-4 py-3 text-slate-400 font-medium">Statut</th>
                  <th className="text-left px-4 py-3 text-slate-400 font-medium hidden lg:table-cell">Début</th>
                  <th className="text-left px-4 py-3 text-slate-400 font-medium hidden lg:table-cell">Durée</th>
                  <th className="text-left px-4 py-3 text-slate-400 font-medium w-12">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredJobs.map((job) => (
                  <Fragment key={job.jobId}>
                    <tr
                      className="border-b border-slate-800/50 hover:bg-slate-800/30 transition-colors cursor-pointer"
                      onClick={() => setExpandedJob(expandedJob === job.jobId ? null : job.jobId)}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          {(job.video?.lastEncodeOutput || job.video?.encodeError || job.failedReason) ? (
                            <div className="text-slate-400">
                              {expandedJob === job.jobId ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                            </div>
                          ) : <div className="w-4" />}
                          <Film className="w-4 h-4 text-slate-500 shrink-0" />
                          <div>
                            <div className="text-white truncate max-w-[280px]" title={job.video?.filename}>
                              {job.video?.filename || 'Inconnu'}
                            </div>
                            {job.video?.width && job.video?.height && (
                              <div className="text-xs text-slate-500 flex items-center gap-1">
                                <Monitor className="w-3 h-3" />
                                {job.video.width}×{job.video.height} • {job.video.videoCodec || '?'}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-300">{job.video?.library?.name || '-'}</td>
                      <td className="px-4 py-3 hidden md:table-cell">
                        <div className="flex items-center gap-1 text-slate-300">
                          <HardDrive className="w-3 h-3 text-slate-500" />
                          {formatSize(job.video?.originalSizeBytes || '0')}
                          {job.state === 'completed' && job.video?.compressedSizeBytes && (
                            <span className="text-green-400 text-xs">→ {formatSize(job.video.compressedSizeBytes)}</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">{getStateBadge(job.state)}</td>
                      <td className="px-4 py-3 text-slate-400 hidden lg:table-cell">{formatTime(job.processedOn)}</td>
                      <td className="px-4 py-3 text-slate-400 hidden lg:table-cell">
                        {formatDuration(job.processedOn, job.finishedOn)}
                      </td>
                      <td className="px-4 py-3">
                        {job.state === 'failed' && (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={(e) => { e.stopPropagation(); removeJob(job.jobId); }}
                            className="text-red-400 hover:text-red-300 hover:bg-red-500/10 h-8 w-8"
                            title="Supprimer ce job"
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        )}
                      </td>
                    </tr>
                    {(expandedJob === job.jobId && (job.video?.lastEncodeOutput || job.video?.encodeError || job.failedReason)) && (
                      <tr key={`${job.jobId}-detail`} className="bg-slate-800/30">
                        <td colSpan={7} className="px-4 py-3">
                          <div className="space-y-2">
                            <div className="flex items-center gap-2 text-sm font-medium text-slate-300">
                              <FileText className="w-4 h-4" />
                              Détails de l'encodage
                            </div>
                            {job.video?.encodeError && (
                              <div className="bg-red-500/10 border border-red-500/20 rounded p-2 text-xs text-red-300 font-mono whitespace-pre-wrap">
                                {job.video.encodeError}
                              </div>
                            )}
                            {job.failedReason && (
                              <div className="bg-red-500/10 border border-red-500/20 rounded p-2 text-xs text-red-300 font-mono whitespace-pre-wrap">
                                {job.failedReason}
                              </div>
                            )}
                            {job.video?.lastEncodeOutput && (
                              <div className="bg-slate-900 border border-slate-700 rounded p-2 text-xs text-slate-300 font-mono whitespace-pre-wrap max-h-48 overflow-y-auto">
                                {job.video.lastEncodeOutput}
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Failed job details */}
      {filter === 'failed' && filteredJobs.some(j => j.failedReason) && (
        <Card className="bg-slate-900 border-slate-800">
          <CardHeader>
            <CardTitle className="text-white text-lg">Détails des erreurs</CardTitle>
            <CardDescription className="text-slate-400">Raisons d'échec des jobs</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {filteredJobs.filter(j => j.failedReason).map((job) => (
              <div key={job.jobId} className="bg-red-500/5 border border-red-500/20 rounded-lg p-3">
                <div className="flex items-center gap-2 mb-1">
                  <XCircle className="w-4 h-4 text-red-400" />
                  <span className="text-sm text-white font-medium">{job.video?.filename || job.jobId}</span>
                </div>
                <p className="text-xs text-red-300 ml-6 line-clamp-3">{job.failedReason}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Auto-refresh indicator */}
      <div className="flex items-center justify-center gap-2 text-xs text-slate-600">
        {!paused && <Loader2 className="w-3 h-3 animate-spin" />}
        {!paused ? `Rafraîchissement automatique toutes les ${POLL_INTERVAL / 1000}s` : 'En pause'}
      </div>
    </div>
  );
}