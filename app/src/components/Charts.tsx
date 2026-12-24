import { useEffect, useRef } from 'react';
import { HolafCharts, type HolafChartHandle } from '@holaf/holaf-charts.js';
import { useTheme } from '@/hooks/useTheme';
import { cssVarColor } from '@/lib/holafTheme';
import type { GlobalStats, Library } from '@/types';

/**
 * Graphiques du tableau de bord — brique holaf `charts`
 * (vendor/holaf/holaf-charts.js, SVG natifs, zéro dépendance).
 * Les couleurs suivent le thème PEH courant (brique `tokens`) via les
 * variables CSS posées sur :root.
 */

export function StatusDonut({ stats }: { stats: GlobalStats }) {
  const { theme } = useTheme();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<HolafChartHandle | null>(null);

  const hasData = [
    stats.SIZE_OK,
    stats.NO_PROFILE,
    stats.SHOULD_COMPRESS + stats.FORCE_COMPRESS,
    stats.COMPRESSING,
    stats.UNTESTED,
    stats.BYPASSED,
    stats.ERROR,
  ].some((v) => v > 0);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const slices = [
      { label: 'Taille OK / Compressées', value: stats.SIZE_OK, color: cssVarColor('--app-success') },
      { label: 'Aucun profil', value: stats.NO_PROFILE ?? 0, color: cssVarColor('--app-text-faint') },
      { label: 'À compresser', value: stats.SHOULD_COMPRESS + stats.FORCE_COMPRESS, color: cssVarColor('--app-warning') },
      { label: 'En cours', value: stats.COMPRESSING, color: cssVarColor('--primary') },
      { label: 'Non scanné', value: stats.UNTESTED, color: cssVarColor('--app-text-muted') },
      { label: 'Exclues', value: stats.BYPASSED, color: cssVarColor('--app-purple') },
      { label: 'Erreur', value: stats.ERROR, color: cssVarColor('--app-error') },
    ].filter(s => s.value > 0);

    if (slices.length === 0) {
      handleRef.current?.destroy();
      handleRef.current = null;
      return;
    }
    const options = {
      labels: slices.map(s => s.label),
      values: slices.map(s => s.value),
      colors: slices.map(s => s.color),
      donut: true,
      legend: { position: 'right' },
      tooltip: true,
      fontSizePx: HolafCharts.defaultFontSizePx,
      height: 240,
    };
    if (!handleRef.current) handleRef.current = HolafCharts.pie(host, options);
    else handleRef.current.update(options);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats.SIZE_OK, stats.NO_PROFILE, stats.SHOULD_COMPRESS, stats.FORCE_COMPRESS, stats.COMPRESSING, stats.UNTESTED, stats.BYPASSED, stats.ERROR, theme]);

  useEffect(() => () => {
    handleRef.current?.destroy();
    handleRef.current = null;
  }, []);

  if (!hasData) {
    return <p className="text-sm text-app-text-muted py-8 text-center">Aucune vidéo à afficher.</p>;
  }
  return <div ref={hostRef} className="holaf-chart-host w-full" />;
}

export function LibraryBars({ libraries }: { libraries: Library[] }) {
  const { theme } = useTheme();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<HolafChartHandle | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const rows = libraries.map(l => ({ label: l.name, value: Math.max(0, Number(l.videoCount) || 0) }));
    if (rows.length === 0) {
      handleRef.current?.destroy();
      handleRef.current = null;
      return;
    }
    const options = {
      labels: rows.map(r => r.label),
      values: rows.map(r => r.value),
      colors: [cssVarColor('--app-accent')],
      unit: 'vidéos',
      tooltip: true,
      fontSizePx: HolafCharts.defaultFontSizePx,
      height: Math.min(600, Math.max(220, rows.length * 56)),
    };
    if (!handleRef.current) handleRef.current = HolafCharts.hbars(host, options);
    else handleRef.current.update(options);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [libraries, theme]);

  useEffect(() => () => {
    handleRef.current?.destroy();
    handleRef.current = null;
  }, []);

  if (libraries.length === 0) {
    return <p className="text-sm text-app-text-muted py-8 text-center">Aucune bibliothèque.</p>;
  }
  return <div ref={hostRef} className="holaf-chart-host w-full" />;
}
