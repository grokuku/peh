import { useEffect, useState } from 'react';
import { Pause, Play } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { api, getErrorMessage } from '@/lib/api';
import { toast } from '@/lib/toast';

/**
 * Bouton de pause/reprise global (header) : suspend les files de scan et
 * d'encodage. Un job déjà en cours termine, les suivants attendent.
 */
export function PauseToggle() {
  const [paused, setPaused] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const settings = await api.get<{ paused?: boolean }>('/api/settings');
        if (!cancelled) setPaused(!!settings.paused);
      } catch {
        if (!cancelled) setPaused(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const toggle = async () => {
    if (paused == null) return;
    const next = !paused;
    setBusy(true);
    try {
      await api.put('/api/settings', { body: { paused: next } });
      setPaused(next);
      toast.info(next ? 'Pause globale activée — scans et encodages suspendus' : 'Reprise — les files repartent');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Impossible de changer l’état de pause'));
    } finally {
      setBusy(false);
    }
  };

  if (paused == null) return null;

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={toggle}
      disabled={busy}
      title={paused ? 'Reprendre les scans et encodages' : 'Mettre en pause les scans et encodages'}
      className={`h-7 px-2 gap-1.5 text-xs ${paused ? 'bg-app-warning/20 text-app-warning border-app-warning/40 hover:bg-app-warning/30' : ''}`}
    >
      {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
      {paused ? (busy ? 'Reprise…' : 'En pause — Reprendre') : 'Pause'}
    </Button>
  );
}
