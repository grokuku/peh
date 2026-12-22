import { useEffect, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ChevronDown, ChevronRight, RefreshCw, RotateCcw } from '@/components/icons';
import { api, getErrorMessage } from '@/lib/api';
import { toast } from '@/lib/toast';
import { useListSelection } from '@/hooks/useListSelection';

interface VideoErrorDto {
  id: string;
  videoId: string | null;
  filename: string | null;
  absolutePath: string | null;
  libraryName: string | null;
  profileName: string | null;
  context: string;
  message: string;
  details: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

interface ErrorsResponse {
  data: VideoErrorDto[];
  total: number;
  page: number;
  totalPages: number;
}

const CONTEXT_BADGES: Record<string, string> = {
  SCAN: 'bg-app-warning/20 text-app-warning border-app-warning/30',
  ENCODE: 'bg-app-error/20 text-app-error border-app-error/30',
  RESTORE: 'bg-app-purple/20 text-app-purple border-app-purple/30',
  MATCH: 'bg-primary/20 text-primary border-primary/30',
  INTEGRITY: 'bg-app-error/20 text-app-error border-app-error/30',
};

const CONTEXT_LABELS: Record<string, string> = {
  SCAN: 'Scan',
  ENCODE: 'Encodage',
  RESTORE: 'Restauration',
  MATCH: 'Matching',
  INTEGRITY: 'Intégrité',
};

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function ErrorHistory() {
  const [data, setData] = useState<ErrorsResponse | null>(null);
  const [page, setPage] = useState(1);
  const [context, setContext] = useState('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const errors = data?.data ?? [];
  const selection = useListSelection(errors.map((e) => e.id));

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({ page: String(page), limit: '100' });
        if (context !== 'all') qs.set('context', context);
        const res = await api.get<ErrorsResponse>(`/api/history/errors?${qs}`);
        if (!cancelled) {
          setData(res);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(getErrorMessage(err, 'Impossible de charger l’historique des erreurs'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [page, context, refreshKey]);

  const handleRetrySelection = async () => {
    if (selection.selectedCount === 0) return;
    setRetrying(true);
    try {
      const res = await api.post<{ retried: number; enqueued: number; skipped: number }>('/api/errors/retry', {
        body: { ids: selection.selectedIds },
      });
      toast.success(`${res.retried} relance(s) — ${res.enqueued} mise(s) en file${res.skipped ? `, ${res.skipped} ignorée(s)` : ''}`);
      selection.clearSelection();
      setExpandedId(null);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Échec de la relance'));
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm text-app-text-muted">
          {data ? `${data.total.toLocaleString('fr-FR')} erreur(s)` : 'Chargement…'}
        </div>
        <div className="flex items-center gap-2">
          <select
            value={context}
            onChange={(e) => { setContext(e.target.value); setPage(1); selection.clearSelection(); }}
            className="bg-muted border border-app-border-light rounded px-2 py-1 text-xs text-app-text"
          >
            <option value="all">Tous contextes</option>
            <option value="SCAN">Scan</option>
            <option value="ENCODE">Encodage</option>
            <option value="RESTORE">Restauration</option>
            <option value="MATCH">Matching</option>
            <option value="INTEGRITY">Intégrité</option>
          </select>
          {selection.selectedCount > 0 && (
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={selection.clearSelection}>
              Tout désélectionner ({selection.selectedCount})
            </Button>
          )}
          <Button
            size="sm"
            onClick={handleRetrySelection}
            disabled={selection.selectedCount === 0 || retrying}
            className="h-7 px-2 gap-1 text-xs"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {retrying ? 'Relance…' : `Retry (${selection.selectedCount})`}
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
                  <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Date</th>
                  <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Contexte</th>
                  <th className="text-left font-medium px-2 py-1.5">Fichier</th>
                  <th className="text-left font-medium px-2 py-1.5">Erreur</th>
                  <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">État</th>
                  <th className="px-2 py-1.5 w-6"></th>
                </tr>
              </thead>
              <tbody>
                {loading && !data ? (
                  <tr><td colSpan={7} className="px-2 py-6 text-center text-app-text-muted">Chargement…</td></tr>
                ) : errors.length === 0 ? (
                  <tr><td colSpan={7} className="px-2 py-6 text-center text-app-text-muted">Aucune erreur enregistrée.</td></tr>
                ) : (
                  errors.map((err) => {
                    const expanded = expandedId === err.id;
                    const selected = selection.isSelected(err.id);
                    return (
                      <FragmentRow
                        key={err.id}
                        err={err}
                        expanded={expanded}
                        selected={selected}
                        onToggleExpand={() => setExpandedId(expanded ? null : err.id)}
                        onSelect={(e) => selection.select(err.id, e)}
                      />
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {data && data.totalPages > 1 && (
            <div className="flex items-center justify-between px-3 py-2 border-t border-app-border text-xs text-app-text-muted">
              <span>Page {data.page} / {data.totalPages}</span>
              <div className="flex gap-1.5">
                <Button variant="outline" size="sm" className="h-6 px-2 text-xs" disabled={page <= 1} onClick={() => { selection.clearSelection(); setExpandedId(null); setPage((p) => Math.max(1, p - 1)); }}>Précédent</Button>
                <Button variant="outline" size="sm" className="h-6 px-2 text-xs" disabled={page >= data.totalPages} onClick={() => { selection.clearSelection(); setExpandedId(null); setPage((p) => p + 1); }}>Suivant</Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

interface FragmentRowProps {
  err: VideoErrorDto;
  expanded: boolean;
  selected: boolean;
  onToggleExpand: () => void;
  onSelect: (e: React.MouseEvent) => void;
}

function FragmentRow({ err, expanded, selected, onToggleExpand, onSelect }: FragmentRowProps) {
  return (
    <>
      <tr className={`border-b border-app-border/40 hover:bg-muted/40 ${selected ? 'bg-primary/10' : ''}`}>
        <td className="px-2 py-1 align-top">
          <input
            type="checkbox"
            checked={selected}
            onChange={() => {}}
            onClick={onSelect}
            aria-label={`Sélectionner ${err.filename ?? 'erreur'}`}
            className="accent-primary align-middle mt-0.5"
          />
        </td>
        <td className="px-2 py-1 whitespace-nowrap text-app-text-muted align-top">{formatDate(err.createdAt)}</td>
        <td className="px-2 py-1 whitespace-nowrap align-top">
          <span className={`inline-block px-1.5 py-0.5 rounded border text-[10px] font-medium ${CONTEXT_BADGES[err.context] ?? 'bg-muted text-app-text-muted border-app-border'}`}>
            {CONTEXT_LABELS[err.context] ?? err.context}
          </span>
        </td>
        <td className="px-2 py-1 max-w-[260px] align-top">
          <div className="truncate text-app-text" title={err.absolutePath ?? ''}>{err.filename ?? '(vidéo supprimée)'}</div>
          <div className="truncate text-[10px] text-app-text-faint">{err.libraryName ?? '-'}{err.profileName ? ` · ${err.profileName}` : ''}</div>
        </td>
        <td className="px-2 py-1 max-w-[420px] align-top">
          <div className="truncate text-app-text-secondary" title={err.message}>{err.message}</div>
        </td>
        <td className="px-2 py-1 whitespace-nowrap align-top">
          {err.resolvedAt ? (
            <span className="text-[10px] text-app-success">relancé</span>
          ) : (
            <span className="text-[10px] text-app-text-faint">—</span>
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
            {err.absolutePath && <div><span className="text-app-text-faint">Chemin :</span> <span className="font-mono break-all">{err.absolutePath}</span></div>}
            <div><span className="text-app-text-faint">Message :</span> <span className="text-app-text-secondary whitespace-pre-wrap break-words">{err.message}</span></div>
            {err.details && (
              <div>
                <span className="text-app-text-faint block mb-0.5">Détails / sortie :</span>
                <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded bg-app-base border border-app-border p-2 font-mono text-[10px] text-app-text-secondary">{err.details}</pre>
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
