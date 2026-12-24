import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Search, Loader2, CheckCircle, XCircle, AlertCircle, Ban, Play } from '@/components/icons';
import { api, getErrorMessage } from '@/lib/api';
import { formatBitrate, formatDuration, formatSize } from '@/lib/utils';

interface SearchVideo {
  id: string;
  filename: string;
  absolutePath: string;
  libraryId: string;
  libraryName: string | null;
  status: string;
  originalSizeBytes: string;
  compressedSizeBytes: string | null;
  duration: number | null;
  width: number | null;
  height: number | null;
  bitrate: string | null;
  videoCodec: string | null;
  videoTags: string | null;
  seriesTitle: string | null;
  matchReason: string | null;
  bypassReason: string | null;
  encodeError: string | null;
  matchedProfileId: string | null;
  profileName: string | null;
}

interface SearchResponse {
  data: SearchVideo[];
  total: number;
  page: number;
  totalPages: number;
  q: string;
}

function StatusBadge({ v }: { v: SearchVideo }) {
  const cls = 'text-[10px] px-1.5 py-0 h-auto font-medium';
  const title = v.encodeError || v.bypassReason || v.matchReason || undefined;
  switch (v.status) {
    case 'UNTESTED': return <Badge title={title} className={`${cls} bg-muted/50 text-app-text-muted border-app-border-light`}>En attente scan</Badge>;
    case 'SIZE_OK': return <Badge title={title} className={`${cls} bg-app-success/20 text-app-success border-app-success/30`}><CheckCircle className="w-3 h-3 mr-1" />Taille OK</Badge>;
    case 'NO_PROFILE': return <Badge title={title} className={`${cls} bg-muted/50 text-app-text-muted border-app-border-light`}><AlertCircle className="w-3 h-3 mr-1" />Aucun profil</Badge>;
    case 'SHOULD_COMPRESS': return <Badge title={title} className={`${cls} bg-app-warning/20 text-app-warning border-app-warning/30`}><AlertCircle className="w-3 h-3 mr-1" />À compresser</Badge>;
    case 'COMPRESSING': return <Badge title={title} className={`${cls} bg-primary/20 text-primary border-primary/30`}><Loader2 className="w-3 h-3 mr-1 animate-spin" />En cours</Badge>;
    case 'BYPASSED': return <Badge title={title} className={`${cls} bg-muted/50 text-app-text-muted border-app-border-light`}><Ban className="w-3 h-3 mr-1" />Bypassée</Badge>;
    case 'FORCE_COMPRESS': return <Badge title={title} className={`${cls} bg-app-purple/20 text-app-purple border-app-purple/30`}><Play className="w-3 h-3 mr-1" />Forcée</Badge>;
    case 'ERROR': return <Badge title={title} className={`${cls} bg-app-error/20 text-app-error border-app-error/30`}><XCircle className="w-3 h-3 mr-1" />Erreur</Badge>;
    default: return <Badge variant="outline" className={cls}>{v.status}</Badge>;
  }
}

export function GlobalSearch() {
  const [searchParams, setSearchParams] = useSearchParams();
  const q = searchParams.get('q') ?? '';
  const [input, setInput] = useState(q);
  const [data, setData] = useState<SearchResponse | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { setInput(q); setPage(1); }, [q]);

  useEffect(() => {
    if (!q.trim()) { setData(null); setError(null); return; }
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({ q, page: String(page), limit: '50' });
        const res = await api.get<SearchResponse>(`/api/videos/search?${qs}`);
        if (!cancelled) {
          setData(res);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(getErrorMessage(err, 'Échec de la recherche'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [q, page]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const next = input.trim();
    if (!next) return;
    setPage(1);
    setSearchParams({ q: next });
  };

  return (
    <div className="space-y-3">
      <form onSubmit={submit} className="flex items-center gap-2">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-app-text-muted/80" />
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Rechercher dans toutes les bibliothèques (nom, titre, tags, chemin…)"
            aria-label="Rechercher un média"
            className="pl-8 bg-muted border-app-border-light h-8 text-xs"
          />
        </div>
        <Button type="submit" size="sm" className="h-8 px-3 text-xs">Rechercher</Button>
      </form>

      {q && data && (
        <div className="text-sm text-app-text-muted">
          {data.total.toLocaleString('fr-FR')} résultat(s) pour « {q} » toutes bibliothèques confondues
        </div>
      )}
      {error && <p className="text-sm text-app-error">{error}</p>}

      {q && (
        <Card className="bg-app-surface border-app-border">
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-app-text-muted border-b border-app-border">
                  <tr>
                    <th className="text-left font-medium px-2 py-1.5">Fichier</th>
                    <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Bibliothèque</th>
                    <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Statut</th>
                    <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Taille</th>
                    <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Durée</th>
                    <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Résolution</th>
                    <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Débit</th>
                    <th className="text-left font-medium px-2 py-1.5 whitespace-nowrap">Codec / Tags</th>
                    <th className="text-left font-medium px-2 py-1.5">Profil / Raison</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && !data ? (
                    <tr><td colSpan={9} className="px-2 py-6 text-center text-app-text-muted">Recherche…</td></tr>
                  ) : !data || data.data.length === 0 ? (
                    <tr><td colSpan={9} className="px-2 py-6 text-center text-app-text-muted">Aucun résultat.</td></tr>
                  ) : (
                    data.data.map((v) => (
                      <tr key={v.id} className="border-b border-app-border/40 hover:bg-muted/40">
                        <td className="px-2 py-1 max-w-[340px]">
                          <div className="truncate text-app-text" title={v.absolutePath}>{v.filename}</div>
                          {v.seriesTitle && <div className="truncate text-[10px] text-app-text-faint">{v.seriesTitle}</div>}
                        </td>
                        <td className="px-2 py-1 whitespace-nowrap">
                          <Link to={`/libraries/${v.libraryId}`} className="text-primary hover:underline">{v.libraryName ?? '-'}</Link>
                        </td>
                        <td className="px-2 py-1 whitespace-nowrap"><StatusBadge v={v} /></td>
                        <td className="px-2 py-1 whitespace-nowrap text-app-text-secondary">
                          {formatSize(v.originalSizeBytes)}
                          {v.compressedSizeBytes && <div className="text-[10px] text-app-success">→ {formatSize(v.compressedSizeBytes)}</div>}
                        </td>
                        <td className="px-2 py-1 whitespace-nowrap text-app-text-secondary">{formatDuration(v.duration)}</td>
                        <td className="px-2 py-1 whitespace-nowrap text-app-text-secondary">{v.width ? `${v.width}×${v.height}` : '-'}</td>
                        <td className="px-2 py-1 whitespace-nowrap text-app-text-secondary">{formatBitrate(v.bitrate)}</td>
                        <td className="px-2 py-1 max-w-[180px]">
                          <div className="text-app-text-secondary">{v.videoCodec?.toUpperCase() || '-'}</div>
                          {v.videoTags && <div className="truncate text-[10px] text-app-text-faint" title={v.videoTags}>{v.videoTags}</div>}
                        </td>
                        <td className="px-2 py-1 max-w-[300px]">
                          {v.profileName && <span className="text-app-text-secondary">{v.profileName}</span>}
                          {(v.matchReason || v.bypassReason || v.encodeError) && (
                            <div className="truncate text-[10px] text-app-text-muted" title={v.matchReason || v.bypassReason || v.encodeError || ''}>
                              {v.matchReason || v.bypassReason || v.encodeError}
                            </div>
                          )}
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
      )}
    </div>
  );
}
