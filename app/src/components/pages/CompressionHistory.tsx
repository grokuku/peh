import { useEffect, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { RefreshCw } from '@/components/icons';
import { api, getErrorMessage } from '@/lib/api';
import { formatBitrate, formatDuration, formatSize } from '@/lib/utils';

interface CompressionRecordDto {
  id: string;
  filename: string;
  absolutePath: string;
  libraryName: string | null;
  profileName: string | null;
  startedAt: string;
  finishedAt: string;
  durationMs: number | null;
  originalSizeBytes: string;
  compressedSizeBytes: string;
  originalBitrate: string | null;
  compressedBitrate: string | null;
  originalVideoCodec: string | null;
  compressedVideoCodec: string | null;
  originalWidth: number | null;
  originalHeight: number | null;
  compressedWidth: number | null;
  compressedHeight: number | null;
  originalDuration: number | null;
  compressedDuration: number | null;
  gainBytes: string;
  gainPercent: number;
  createdAt: string;
}

interface HistoryResponse {
  data: CompressionRecordDto[];
  total: number;
  page: number;
  totalPages: number;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function formatRes(w: number | null, h: number | null): string {
  return w && h ? `${w}×${h}` : '-';
}

export function CompressionHistory() {
  const [data, setData] = useState<HistoryResponse | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await api.get<HistoryResponse>(`/api/history/compressions?page=${page}&limit=100`);
        if (!cancelled) {
          setData(res);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(getErrorMessage(err, 'Impossible de charger l’historique'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [page, refreshKey]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm text-app-text-muted">
          {data ? `${data.total.toLocaleString('fr-FR')} compression(s) réussie(s)` : 'Chargement…'}
        </div>
        <Button variant="outline" size="sm" onClick={() => setRefreshKey((k) => k + 1)} className="h-7 px-2 gap-1 text-xs">
          <RefreshCw className="w-3.5 h-3.5" /> Actualiser
        </Button>
      </div>

      {error && <p className="text-sm text-app-error">{error}</p>}

      <Card className="bg-app-surface border-app-border">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-app-text-muted border-b border-app-border">
                <tr>
                  <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Date</th>
                  <th className="text-left font-medium px-2 py-1.5">Fichier</th>
                  <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Profil</th>
                  <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Avant → Après</th>
                  <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Gain</th>
                  <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Débit</th>
                  <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Codec</th>
                  <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Résolution</th>
                </tr>
              </thead>
              <tbody>
                {loading && !data ? (
                  <tr><td colSpan={8} className="px-2 py-6 text-center text-app-text-muted">Chargement…</td></tr>
                ) : !data || data.data.length === 0 ? (
                  <tr><td colSpan={8} className="px-2 py-6 text-center text-app-text-muted">Aucune compression enregistrée.</td></tr>
                ) : (
                  data.data.map((r) => (
                    <tr key={r.id} className="border-b border-app-border/40 hover:bg-muted/40">
                      <td className="px-2 py-1 whitespace-nowrap text-app-text-muted">{formatDate(r.finishedAt)}</td>
                      <td className="px-2 py-1 max-w-[280px]">
                        <div className="truncate text-app-text" title={r.absolutePath}>{r.filename}</div>
                        <div className="truncate text-[10px] text-app-text-faint">
                          {r.libraryName ?? '-'} · dur. {formatDuration(r.originalDuration)}
                          {r.durationMs != null ? ` · ${Math.round(r.durationMs / 1000)}s de traitement` : ''}
                        </div>
                      </td>
                      <td className="px-2 py-1 whitespace-nowrap text-app-text-secondary max-w-[140px] truncate" title={r.profileName ?? ''}>
                        {r.profileName ?? '-'}
                      </td>
                      <td className="px-2 py-1 whitespace-nowrap text-app-text-secondary">
                        {formatSize(r.originalSizeBytes)} → {formatSize(r.compressedSizeBytes)}
                      </td>
                      <td className="px-2 py-1 whitespace-nowrap text-app-success font-medium">
                        {r.gainPercent.toFixed(1)}%
                        <span className="text-app-text-faint font-normal ml-1">({formatSize(r.gainBytes)})</span>
                      </td>
                      <td className="px-2 py-1 whitespace-nowrap text-app-text-secondary">
                        {formatBitrate(r.originalBitrate)} → {formatBitrate(r.compressedBitrate)}
                      </td>
                      <td className="px-2 py-1 whitespace-nowrap text-app-text-secondary">
                        {r.originalVideoCodec ?? '-'} → {r.compressedVideoCodec ?? '-'}
                      </td>
                      <td className="px-2 py-1 whitespace-nowrap text-app-text-secondary">
                        {formatRes(r.originalWidth, r.originalHeight)} → {formatRes(r.compressedWidth, r.compressedHeight)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {data && data.totalPages > 1 && (
            <div className="flex items-center justify-between px-3 py-2 border-t border-app-border text-xs text-app-text-muted">
              <span>Page {data.page} / {data.totalPages}</span>
              <div className="flex gap-1.5">
                <Button variant="outline" size="sm" className="h-6 px-2 text-xs" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Précédent</Button>
                <Button variant="outline" size="sm" className="h-6 px-2 text-xs" disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)}>Suivant</Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
