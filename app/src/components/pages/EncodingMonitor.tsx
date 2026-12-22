import { useState, useEffect, useCallback, useRef, Fragment } from 'react';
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
} from '@/components/icons';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { formatSize } from '@/lib/utils';
import { api } from '@/lib/api';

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

/**
 * Sortie d'encodage d'une vidéo : flux SSE en direct quand le job est actif,
 * sinon dernière sortie stockée en base.
 */
function LiveEncodeOutput({
  videoId,
  active,
  fallback,
  encodeError,
  failedReason,
}: {
  videoId: string;
  active: boolean;
  fallback: string | null;
  encodeError: string | null;
  failedReason: string | null;
}) {
  const [liveText, setLiveText] = useState('');
  const [statusLine, setStatusLine] = useState('');
  const [connected, setConnected] = useState(false);
  const [ended, setEnded] = useState(false);
  const preRef = useRef<HTMLPreElement | null>(null);

  useEffect(() => {
    if (!active) return;
    setLiveText('');
    setStatusLine('');
    setConnected(false);
    setEnded(false);
    const es = new EventSource(`/api/encode/${encodeURIComponent(videoId)}/stream`);
    es.onopen = () => setConnected(true);
    es.addEventListener('log', (ev) => {
      try {
        const chunk = JSON.parse((ev as MessageEvent).data);
        if (typeof chunk === 'string') {
          setLiveText((prev) => (prev + chunk).slice(-120000));
        }
      } catch { /* ignore */ }
    });
    es.addEventListener('status', (ev) => {
      try {
        const s = JSON.parse((ev as MessageEvent).data);
        if (typeof s === 'string') setStatusLine(s);
      } catch { /* ignore */ }
    });
    es.addEventListener('done', () => {
      setEnded(true);
      setConnected(false);
      es.close();
    });
    es.onerror = () => setConnected(false);
    return () => { es.close(); };
  }, [videoId, active]);

  useEffect(() => {
    const pre = preRef.current;
    if (pre) pre.scrollTop = pre.scrollHeight;
  }, [liveText, statusLine, active]);

  const displayed = active ? liveText : (fallback || liveText);
  const withStatus = active && statusLine
    ? (displayed ? displayed + (displayed.endsWith('\n') ? '' : '\n') + statusLine : statusLine)
    : displayed;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-sm font-medium text-app-text-secondary">
        <FileText className="w-4 h-4" />
        {active ? 'Sortie en direct' : "Dernière sortie d'encodage"}
        {active && (
          <span className={`text-[10px] px-1.5 py-0.5 rounded border ${connected ? 'text-app-success border-app-success/30 bg-app-success/10' : 'text-app-warning border-app-warning/30 bg-app-warning/10'}`}>
            {connected ? '● en direct' : 'connexion…'}
          </span>
        )}
        {active && ended && <span className="text-[10px] text-app-text-faint">terminé</span>}
      </div>
      {encodeError && (
        <div className="bg-app-error/10 border border-app-error/20 rounded p-2 text-xs text-app-error/80 font-mono whitespace-pre-wrap">
          {encodeError}
        </div>
      )}
      {failedReason && (
        <div className="bg-app-error/10 border border-app-error/20 rounded p-2 text-xs text-app-error/80 font-mono whitespace-pre-wrap">
          {failedReason}
        </div>
      )}
      <pre ref={preRef} className="bg-app-surface border border-app-border-light rounded p-2 text-xs text-app-text-secondary font-mono whitespace-pre-wrap max-h-72 overflow-y-auto">
        {withStatus || (active ? (connected ? 'En attente de sortie…' : 'Connexion au flux de sortie…') : 'Aucune sortie enregistrée.')}
      </pre>
    </div>
  );
}

export function EncodingMonitor() {
  const [data, setData] = useState<JobsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [paused, setPaused] = useState(false);
  const [filter, setFilter] = useState<'all' | 'active' | 'waiting' | 'completed' | 'failed'>('all');
  const [expandedJob, setExpandedJob] = useState<string | null>(null);

  const fetchJobs = useCallback(async () => {
    try {
      const json = await api.get<JobsData>('/api/jobs');
      setData(json);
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
      await api.delete(`/api/jobs/${jobId}`);
      await fetchJobs();
    } catch (err) {
      console.error('Failed to remove job:', err);
    }
  }, [fetchJobs]);

  const clearFailedJobs = useCallback(async () => {
    try {
      await api.delete('/api/jobs?state=failed&limit=5000');
      await fetchJobs();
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
        return <Badge className="bg-primary/20 text-primary border-primary/30"><Loader2 className="w-3 h-3 mr-1 animate-spin" />En cours</Badge>;
      case 'waiting':
        return <Badge className="bg-app-warning/20 text-app-warning border-app-warning/30"><Clock className="w-3 h-3 mr-1" />En file</Badge>;
      case 'delayed':
        return <Badge className="bg-app-purple/20 text-app-purple border-app-purple/30"><Clock className="w-3 h-3 mr-1" />Différé</Badge>;
      case 'completed':
        return <Badge className="bg-app-success/20 text-app-success border-app-success/30"><CheckCircle className="w-3 h-3 mr-1" />Terminé</Badge>;
      case 'failed':
        return <Badge className="bg-app-error/20 text-app-error border-app-error/30"><XCircle className="w-3 h-3 mr-1" />Échoué</Badge>;
      default:
        return <Badge variant="outline">{state}</Badge>;
    }
  };

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 text-primary animate-spin" />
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
          <h2 className="text-2xl font-bold text-app-text">Encodage en cours</h2>
          <p className="text-app-text-muted mt-1">
            Surveillance des jobs de compression en temps réel
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            onClick={() => { setPaused(!paused); if (paused) fetchJobs(); }}
            className={`border-app-border-light ${paused ? 'text-app-warning' : 'text-app-text-muted'}`}
            title={paused ? 'Reprendre' : 'Pause'}
            aria-label={paused ? 'Reprendre le rafraîchissement' : 'Mettre en pause le rafraîchissement'}
          >
            {paused ? <RefreshCw className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
          </Button>
          <Button variant="outline" size="icon" onClick={fetchJobs} className="border-app-border-light text-app-text-muted" aria-label="Rafraîchir maintenant" title="Rafraîchir">
            <RefreshCw className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {/* Paused indicator */}
      {paused && (
        <div className="flex items-center gap-2 bg-app-warning/10 border border-app-warning/20 text-app-warning px-4 py-2 rounded-lg text-sm">
          <Pause className="w-4 h-4" />
          Rafraîchissement en pause
        </div>
      )}

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <Card className="bg-app-surface border-app-border focus:outline-none focus:ring-2 focus:ring-ring rounded-lg" onClick={() => setFilter(filter === 'active' ? 'all' : 'active')} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') setFilter(filter === 'active' ? 'all' : 'active'); }} aria-label="Filtrer par jobs en cours" >
          <CardContent className="pt-4 cursor-pointer hover:bg-muted/50 transition-colors rounded-lg">
            <div className="text-2xl font-bold text-primary">{counts.active}</div>
            <div className="text-xs text-app-text-muted/80 flex items-center gap-1"><Activity className="w-3 h-3" />En cours</div>
          </CardContent>
        </Card>
        <Card className="bg-app-surface border-app-border focus:outline-none focus:ring-2 focus:ring-ring rounded-lg" onClick={() => setFilter(filter === 'waiting' ? 'all' : 'waiting')} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') setFilter(filter === 'waiting' ? 'all' : 'waiting'); }} aria-label="Filtrer par jobs en file">
          <CardContent className="pt-4 cursor-pointer hover:bg-muted/50 transition-colors rounded-lg">
            <div className="text-2xl font-bold text-app-warning">{counts.waiting}</div>
            <div className="text-xs text-app-text-muted/80 flex items-center gap-1"><Clock className="w-3 h-3" />En file</div>
          </CardContent>
        </Card>
        <Card className="bg-app-surface border-app-border focus:outline-none focus:ring-2 focus:ring-ring rounded-lg" onClick={() => setFilter(filter === 'completed' ? 'all' : 'completed')} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') setFilter(filter === 'completed' ? 'all' : 'completed'); }} aria-label="Filtrer par jobs terminés">
          <CardContent className="pt-4 cursor-pointer hover:bg-muted/50 transition-colors rounded-lg">
            <div className="text-2xl font-bold text-app-success">{counts.completed}</div>
            <div className="text-xs text-app-text-muted/80 flex items-center gap-1"><CheckCircle className="w-3 h-3" />Terminés</div>
          </CardContent>
        </Card>
        <Card className="bg-app-surface border-app-border focus:outline-none focus:ring-2 focus:ring-ring rounded-lg" onClick={() => setFilter(filter === 'failed' ? 'all' : 'failed')} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') setFilter(filter === 'failed' ? 'all' : 'failed'); }} aria-label="Filtrer par jobs échoués">
          <CardContent className="pt-4 cursor-pointer hover:bg-muted/50 transition-colors rounded-lg">
            <div className="text-2xl font-bold text-app-error">{counts.failed}</div>
            <div className="text-xs text-app-text-muted/80 flex items-center gap-1"><XCircle className="w-3 h-3" />Échoués</div>
          </CardContent>
        </Card>
        <Card className="bg-app-surface border-app-border">
          <CardContent className="pt-4">
            <div className="text-2xl font-bold text-app-text-muted">{counts.active + counts.waiting + counts.delayed}</div>
            <div className="text-xs text-app-text-muted/80 flex items-center gap-1"><ListOrdered className="w-3 h-3" />Total en attente</div>
          </CardContent>
        </Card>
      </div>

      {/* Active filter label */}
      {filter !== 'all' && (
        <div className="flex items-center gap-2 text-sm text-app-text-muted">
          <span>Filtre : <span className="text-app-text font-medium">{filter === 'active' ? 'En cours' : filter === 'waiting' ? 'En file' : filter === 'completed' ? 'Terminés' : 'Échoués'}</span></span>
          <Button variant="ghost" size="sm" onClick={() => setFilter('all')} className="text-xs h-6 px-2">
            Effacer
          </Button>
          {filter === 'failed' && counts.failed > 0 && (
            <Button variant="ghost" size="sm" onClick={clearFailedJobs} className="text-xs h-6 px-2 text-app-error hover:text-app-error/80">
              <Trash2 className="w-3 h-3 mr-1" />Tout supprimer ({counts.failed})
            </Button>
          )}
        </div>
      )}

      {/* Jobs Table */}
      <div className="bg-app-surface/50 rounded-lg border border-app-border overflow-hidden">
        {filteredJobs.length === 0 ? (
          <div className="py-12 text-center">
            <Activity className="w-12 h-12 text-app-text-faint mx-auto mb-4" />
            <h3 className="text-lg font-medium text-app-text-secondary mb-2">
              {filter === 'all' ? 'Aucun job' : `Aucun job ${filter}`}
            </h3>
            <p className="text-sm text-app-text-muted/80">
              Les jobs de compression apparaîtront ici lorsqu'ils seront en file.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-app-border bg-app-surface/80">
                  <th className="text-left px-4 py-3 text-app-text-muted font-medium">Fichier</th>
                  <th className="text-left px-4 py-3 text-app-text-muted font-medium">Bibliothèque</th>
                  <th className="text-left px-4 py-3 text-app-text-muted font-medium hidden md:table-cell">Taille</th>
                  <th className="text-left px-4 py-3 text-app-text-muted font-medium">Statut</th>
                  <th className="text-left px-4 py-3 text-app-text-muted font-medium hidden lg:table-cell">Début</th>
                  <th className="text-left px-4 py-3 text-app-text-muted font-medium hidden lg:table-cell">Durée</th>
                  <th className="text-left px-4 py-3 text-app-text-muted font-medium w-12">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredJobs.map((job) => {
                  const hasDetails = job.state === 'active' || !!(job.video?.lastEncodeOutput || job.video?.encodeError || job.failedReason);
                  return (
                  <Fragment key={job.jobId}>
                    <tr
                      className="border-b border-app-border/50 hover:bg-muted/30 transition-colors cursor-pointer"
                      onClick={() => setExpandedJob(expandedJob === job.jobId ? null : job.jobId)}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          {hasDetails ? (
                            <div className="text-app-text-muted">
                              {expandedJob === job.jobId ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                            </div>
                          ) : <div className="w-4" />}
                          <Film className="w-4 h-4 text-app-text-muted/80 shrink-0" />
                          <div>
                            <div className="text-app-text truncate max-w-[280px]" title={job.video?.filename}>
                              {job.video?.filename || 'Inconnu'}
                            </div>
                            {job.video?.width && job.video?.height && (
                              <div className="text-xs text-app-text-muted/80 flex items-center gap-1">
                                <Monitor className="w-3 h-3" />
                                {job.video.width}×{job.video.height} • {job.video.videoCodec || '?'}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-app-text-secondary">{job.video?.library?.name || '-'}</td>
                      <td className="px-4 py-3 hidden md:table-cell">
                        <div className="flex items-center gap-1 text-app-text-secondary">
                          <HardDrive className="w-3 h-3 text-app-text-muted/80" />
                          {formatSize(job.video?.originalSizeBytes || '0')}
                          {job.state === 'completed' && job.video?.compressedSizeBytes && (
                            <span className="text-app-success text-xs">→ {formatSize(job.video.compressedSizeBytes)}</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">{getStateBadge(job.state)}</td>
                      <td className="px-4 py-3 text-app-text-muted hidden lg:table-cell">{formatTime(job.processedOn)}</td>
                      <td className="px-4 py-3 text-app-text-muted hidden lg:table-cell">
                        {formatDuration(job.processedOn, job.finishedOn)}
                      </td>
                      <td className="px-4 py-3">
                        {job.state === 'failed' && (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={(e) => { e.stopPropagation(); removeJob(job.jobId); }}
                            className="text-app-error hover:text-app-error/80 hover:bg-app-error/10 h-8 w-8"
                            title="Supprimer ce job"
                            aria-label="Supprimer ce job"
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        )}
                      </td>
                    </tr>
                    {expandedJob === job.jobId && hasDetails && (
                      <tr key={`${job.jobId}-detail`} className="bg-muted/30">
                        <td colSpan={7} className="px-4 py-3">
                          <LiveEncodeOutput
                            videoId={job.videoId}
                            active={job.state === 'active'}
                            fallback={job.video?.lastEncodeOutput ?? null}
                            encodeError={job.video?.encodeError ?? null}
                            failedReason={job.failedReason ?? null}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Failed job details */}
      {filter === 'failed' && filteredJobs.some(j => j.failedReason) && (
        <Card className="bg-app-surface border-app-border">
          <CardHeader>
            <CardTitle className="text-app-text text-lg">Détails des erreurs</CardTitle>
            <CardDescription className="text-app-text-muted">Raisons d'échec des jobs</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {filteredJobs.filter(j => j.failedReason).map((job) => (
              <div key={job.jobId} className="bg-app-error/5 border border-app-error/20 rounded-lg p-3">
                <div className="flex items-center gap-2 mb-1">
                  <XCircle className="w-4 h-4 text-app-error" />
                  <span className="text-sm text-app-text font-medium">{job.video?.filename || job.jobId}</span>
                </div>
                <p className="text-xs text-app-error/80 ml-6 line-clamp-3">{job.failedReason}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Auto-refresh indicator */}
      <div className="flex items-center justify-center gap-2 text-xs text-app-text-faint">
        {!paused && <Loader2 className="w-3 h-3 animate-spin" />}
        {!paused ? `Rafraîchissement automatique toutes les ${POLL_INTERVAL / 1000}s` : 'En pause'}
      </div>
    </div>
  );
}