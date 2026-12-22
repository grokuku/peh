import { useEffect, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ChevronDown, ChevronRight, RefreshCw, Wrench, Copy, Trash2 } from '@/components/icons';
import { api, getErrorMessage } from '@/lib/api';
import { toast } from '@/lib/toast';
import { confirmAction } from '@/lib/modal';
import { formatSize } from '@/lib/utils';
import { useListSelection } from '@/hooks/useListSelection';

interface ProblemError {
  id: string;
  videoId: string | null;
  filename: string | null;
  absolutePath: string | null;
  libraryName: string | null;
  message: string;
  details: string | null;
  createdAt: string;
  resolvedAt: string | null;
  video?: {
    id: string;
    status: string;
    originalSizeBytes: string;
    compressedSizeBytes: string | null;
    duration: number | null;
    width: number | null;
    height: number | null;
  } | null;
}

interface ProblemsResponse {
  data: ProblemError[];
  repairing: string[];
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function Problems() {
  const [data, setData] = useState<ProblemsResponse | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const problems = data?.data ?? [];
  const repairing = data?.repairing ?? [];
  const selectableVideoIds = problems.map((p) => p.videoId).filter((id): id is string => !!id);
  const selection = useListSelection(selectableVideoIds);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await api.get<ProblemsResponse>('/api/integrity/problems');
        if (!cancelled) {
          setData(res);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(getErrorMessage(err, 'Impossible de charger les problèmes'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [refreshKey]);

  // Auto-refresh tant que des réparations tournent
  useEffect(() => {
    if (repairing.length === 0) return;
    const interval = setInterval(() => setRefreshKey((k) => k + 1), 5000);
    return () => clearInterval(interval);
  }, [repairing.length]);

  const repairVideos = async (videoIds: string[]) => {
    const ids = videoIds.filter(Boolean);
    if (ids.length === 0) {
      toast.warning('Aucune vidéo sélectionnée');
      return;
    }
    const ok = await confirmAction({
      title: 'Réparer avec mkvmerge ?',
      description: `mkvmerge va réécrire ${ids.length} fichier(s) (long). L'original sera conservé en « .corrupt » et le fichier réparé prendra sa place ; la fin corrompue peut être tronquée.`,
      confirmLabel: 'Réparer',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await api.post<{ queued: number; skipped: number }>('/api/integrity/repair', {
        body: { videoIds: ids },
      });
      toast.info(`${res.queued} réparation(s) lancée(s)${res.skipped ? `, ${res.skipped} ignorée(s)` : ''}`);
      selection.clearSelection();
      setRefreshKey((k) => k + 1);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Impossible de lancer la réparation'));
    } finally {
      setBusy(false);
    }
  };

  const deleteVideos = async (videoIds: string[]) => {
    const ids = videoIds.filter(Boolean);
    if (ids.length === 0) {
      toast.warning('Aucune vidéo sélectionnée');
      return;
    }
    const ok = await confirmAction({
      title: 'Supprimer les fichiers ?',
      description: `Supprime ${ids.length} fichier(s) du disque ET de la base (pour pouvoir les re-télécharger). Action irréversible.`,
      confirmLabel: 'Supprimer',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await api.post<{ deleted: number; filesDeleted: number; skipped: number }>('/api/integrity/delete', {
        body: { videoIds: ids },
      });
      toast.success(`${res.deleted} vidéo(s) supprimée(s) (${res.filesDeleted} fichier(s) du disque)${res.skipped ? `, ${res.skipped} ignorée(s)` : ''}`);
      selection.clearSelection();
      setRefreshKey((k) => k + 1);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Impossible de supprimer'));
    } finally {
      setBusy(false);
    }
  };

  const copyPaths = async (paths: string[]) => {
    const text = paths.filter(Boolean).join('\n');
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${paths.length} chemin(s) copié(s)`);
    } catch {
      toast.error('Impossible de copier dans le presse-papiers');
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm text-app-text-muted">
          {data ? `${problems.length} fichier(s) à problème détecté(s)` : 'Chargement…'}
          {repairing.length > 0 && <span className="text-primary ml-2">· {repairing.length} réparation(s) en cours</span>}
        </div>
        <div className="flex items-center gap-2">
          {selection.selectedCount > 0 && (
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={selection.clearSelection}>
              Tout désélectionner ({selection.selectedCount})
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={selection.selectedCount === 0}
            onClick={() => copyPaths(problems.filter((p) => p.videoId && selection.isSelected(p.videoId)).map((p) => p.absolutePath ?? ''))}
            className="h-7 px-2 gap-1 text-xs"
          >
            <Copy className="w-3.5 h-3.5" /> Copier chemins ({selection.selectedCount})
          </Button>
          <Button
            size="sm"
            disabled={selection.selectedCount === 0 || busy}
            onClick={() => repairVideos(selection.selectedIds)}
            className="h-7 px-2 gap-1 text-xs"
          >
            <Wrench className="w-3.5 h-3.5" /> Réparer ({selection.selectedCount})
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={selection.selectedCount === 0 || busy}
            onClick={() => deleteVideos(selection.selectedIds)}
            className="h-7 px-2 gap-1 text-xs border-app-error/50 text-app-error hover:bg-app-error/10"
          >
            <Trash2 className="w-3.5 h-3.5" /> Supprimer ({selection.selectedCount})
          </Button>
          <Button variant="outline" size="sm" onClick={() => setRefreshKey((k) => k + 1)} className="h-7 px-2 gap-1 text-xs">
            <RefreshCw className="w-3.5 h-3.5" /> Actualiser
          </Button>
        </div>
      </div>

      {error && <p className="text-sm text-app-error">{error}</p>}

      <Card className="bg-app-surface border-app-border">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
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
                  <th className="text-left font-medium px-2 py-1.5">Fichier</th>
                  <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Taille</th>
                  <th className="text-left font-medium px-2 py-1.5">Problème</th>
                  <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Détecté le</th>
                  <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Action</th>
                  <th className="px-2 py-1.5 w-6"></th>
                </tr>
              </thead>
              <tbody>
                {loading && !data ? (
                  <tr><td colSpan={7} className="px-2 py-6 text-center text-app-text-muted">Chargement…</td></tr>
                ) : problems.length === 0 ? (
                  <tr><td colSpan={7} className="px-2 py-6 text-center text-app-text-muted">Aucun fichier à problème.</td></tr>
                ) : (
                  problems.map((p) => {
                    const expanded = expandedId === p.id;
                    const vid = p.videoId;
                    const selected = !!vid && selection.isSelected(vid);
                    const isRepairing = !!vid && repairing.includes(vid);
                    return (
                      <FragmentRow
                        key={p.id}
                        p={p}
                        expanded={expanded}
                        selected={selected}
                        isRepairing={isRepairing}
                        onToggleExpand={() => setExpandedId(expanded ? null : p.id)}
                        onSelect={(e) => { if (vid) selection.select(vid, e); }}
                        onCopy={() => copyPaths([p.absolutePath ?? ''])}
                        onRepair={() => { if (vid) repairVideos([vid]); }}
                        onDelete={() => { if (vid) deleteVideos([vid]); }}
                        busy={busy}
                      />
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

interface FragmentRowProps {
  p: ProblemError;
  expanded: boolean;
  selected: boolean;
  isRepairing: boolean;
  busy: boolean;
  onToggleExpand: () => void;
  onSelect: (e: React.MouseEvent) => void;
  onCopy: () => void;
  onRepair: () => void;
  onDelete: () => void;
}

function FragmentRow({ p, expanded, selected, isRepairing, busy, onToggleExpand, onSelect, onCopy, onRepair, onDelete }: FragmentRowProps) {
  return (
    <>
      <tr className={`border-b border-app-border/40 hover:bg-muted/40 ${selected ? 'bg-primary/10' : ''}`}>
        <td className="px-2 py-1 align-top">
          <input
            type="checkbox"
            checked={selected}
            disabled={!p.videoId}
            onChange={() => {}}
            onClick={onSelect}
            aria-label={`Sélectionner ${p.filename ?? 'problème'}`}
            className="accent-primary align-middle mt-0.5"
          />
        </td>
        <td className="px-2 py-1 max-w-[340px]">
          <div className="truncate text-app-text" title={p.absolutePath ?? ''}>{p.filename ?? '(vidéo supprimée)'}</div>
          <div className="truncate text-[10px] text-app-text-faint">{p.libraryName ?? '-'}</div>
        </td>
        <td className="px-2 py-1 whitespace-nowrap text-app-text-secondary">
          {p.video ? formatSize(p.video.originalSizeBytes) : '-'}
        </td>
        <td className="px-2 py-1 max-w-[380px]">
          <div className="truncate text-app-error" title={p.message}>{p.message}</div>
        </td>
        <td className="px-2 py-1 whitespace-nowrap text-app-text-muted">{formatDate(p.createdAt)}</td>
        <td className="px-2 py-1 whitespace-nowrap">
          {isRepairing ? (
            <span className="text-[10px] text-primary">Réparation en cours…</span>
          ) : (
            <div className="flex items-center gap-1">
              <Button variant="outline" size="sm" disabled={busy || !p.videoId} onClick={onRepair} className="h-6 px-2 text-[10px] gap-1">
                <Wrench className="w-3 h-3" /> Réparer
              </Button>
              <Button variant="ghost" size="sm" onClick={onCopy} className="h-6 px-2 text-[10px] gap-1" title="Copier le chemin complet">
                <Copy className="w-3 h-3" /> Chemin
              </Button>
              <Button variant="ghost" size="sm" disabled={busy || !p.videoId} onClick={onDelete} className="h-6 px-2 text-[10px] gap-1 text-app-error" title="Supprimer le fichier du disque et de la base">
                <Trash2 className="w-3 h-3" /> Supprimer
              </Button>
            </div>
          )}
        </td>
        <td className="px-2 py-1 align-top">
          <button
            type="button"
            onClick={onToggleExpand}
            className="text-app-text-muted hover:text-app-text"
            aria-label={expanded ? 'Masquer les détails' : 'Afficher les détails'}
            title={expanded ? 'Masquer les détails' : 'Afficher les détails'}
          >
            {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>
        </td>
      </tr>
      {expanded && (
        <tr className="border-b border-app-border/40 bg-muted/20">
          <td colSpan={7} className="px-4 py-2 text-[11px] text-app-text-muted space-y-1">
            {p.absolutePath && <div><span className="text-app-text-faint">Chemin :</span> <span className="font-mono break-all">{p.absolutePath}</span></div>}
            <div><span className="text-app-text-faint">Message :</span> <span className="text-app-text-secondary whitespace-pre-wrap break-words">{p.message}</span></div>
            {p.details && (
              <div>
                <span className="text-app-text-faint block mb-0.5">Sortie / détails :</span>
                <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded bg-app-base border border-app-border p-2 font-mono text-[10px] text-app-text-secondary">{p.details}</pre>
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
