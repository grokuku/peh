import { useEffect, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { RefreshCw } from '@/components/icons';
import { api, getErrorMessage } from '@/lib/api';
import { toast } from '@/lib/toast';
import { formatBitrate, formatDuration, formatSize } from '@/lib/utils';

interface QueueVideo {
  id: string;
  filename: string;
  absolutePath: string;
  status: string;
  originalSizeBytes: string;
  duration: number | null;
  width: number | null;
  height: number | null;
  bitrate: string | null;
  videoCodec: string | null;
  matchedProfileId: string | null;
  profileName: string | null;
  profileType: string | null;
  matchReason: string | null;
  library?: { id: string; name: string } | null;
}

interface ToCompressResponse {
  data: QueueVideo[];
  total: number;
  page: number;
  totalPages: number;
  sort: string;
}

const SORT_OPTIONS: { value: string; label: string }[] = [
  { value: 'size_desc', label: 'Taille ↓ (plus grosses d’abord)' },
  { value: 'size_asc', label: 'Taille ↑ (plus petites d’abord)' },
  { value: 'filename_asc', label: 'Nom A → Z' },
  { value: 'filename_desc', label: 'Nom Z → A' },
  { value: 'duration_desc', label: 'Durée ↓ (plus longues d’abord)' },
  { value: 'duration_asc', label: 'Durée ↑ (plus courtes d’abord)' },
  { value: 'createdAt_desc', label: 'Date d’ajout ↓' },
  { value: 'createdAt_asc', label: 'Date d’ajout ↑' },
];

export function ToCompress() {
  const [data, setData] = useState<ToCompressResponse | null>(null);
  const [sort, setSort] = useState('');
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({ page: String(page), limit: '100' });
        if (sort) qs.set('sort', sort);
        const res = await api.get<ToCompressResponse>(`/api/videos/to-compress?${qs}`);
        if (cancelled) return;
        setData(res);
        if (!sort) setSort(res.sort);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(getErrorMessage(err, 'Impossible de charger la liste'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [page, sort, refreshKey]);

  const activeSort = sort || data?.sort || 'size_desc';

  const handleSortChange = async (next: string) => {
    setSort(next);
    setPage(1);
    try {
      await api.put('/api/settings', { body: { encodeSort: next } });
      toast.info('Ordre de la file d’encodage mis à jour');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Impossible de mettre à jour le tri'));
    }
  };

  const refresh = () => {
    setPage(1);
    setRefreshKey((k) => k + 1);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm text-app-text-muted">
          {data ? `${data.total.toLocaleString('fr-FR')} vidéo(s) à compresser` : 'Chargement…'}
          <span className="text-app-text-faint ml-2">— l’ordre choisi définit la file d’encodage</span>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs text-app-text-muted flex items-center gap-1.5">
            Ordre / file :
            <select
              value={activeSort}
              onChange={(e) => handleSortChange(e.target.value)}
              className="bg-muted border border-app-border-light rounded px-2 py-1 text-xs text-app-text"
            >
              {SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </label>
          <Button variant="outline" size="sm" onClick={refresh} className="h-7 px-2 gap-1 text-xs">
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
                  <th className="text-left font-medium px-2 py-1.5">Fichier</th>
                  <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Taille</th>
                  <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Durée</th>
                  <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Résolution</th>
                  <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Bitrate</th>
                  <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Profil</th>
                  <th className="text-left font-medium px-2 py-1.5">Raison</th>
                </tr>
              </thead>
              <tbody>
                {loading && !data ? (
                  <tr><td colSpan={7} className="px-2 py-6 text-center text-app-text-muted">Chargement…</td></tr>
                ) : !data || data.data.length === 0 ? (
                  <tr><td colSpan={7} className="px-2 py-6 text-center text-app-text-muted">Aucune vidéo en attente de compression.</td></tr>
                ) : (
                  data.data.map((v) => (
                    <tr key={v.id} className="border-b border-app-border/40 hover:bg-muted/40">
                      <td className="px-2 py-1 max-w-[320px]">
                        <div className="truncate text-app-text" title={v.absolutePath}>{v.filename}</div>
                        <div className="truncate text-[10px] text-app-text-faint">{v.library?.name ?? '-'}</div>
                      </td>
                      <td className="px-2 py-1 whitespace-nowrap text-app-text-secondary">{formatSize(v.originalSizeBytes)}</td>
                      <td className="px-2 py-1 whitespace-nowrap text-app-text-secondary">{formatDuration(v.duration)}</td>
                      <td className="px-2 py-1 whitespace-nowrap text-app-text-secondary">
                        {v.width && v.height ? `${v.width}×${v.height}` : '-'}
                      </td>
                      <td className="px-2 py-1 whitespace-nowrap text-app-text-secondary">{formatBitrate(v.bitrate)}</td>
                      <td className="px-2 py-1 whitespace-nowrap">
                        <span className="text-app-text-secondary">{v.profileName ?? '-'}</span>
                        {v.profileType && <span className="text-[10px] text-app-text-faint ml-1">{v.profileType}</span>}
                      </td>
                      <td className="px-2 py-1 text-app-text-muted max-w-[420px]">
                        <div className="truncate" title={v.matchReason ?? ''}>{v.matchReason ?? '-'}</div>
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
