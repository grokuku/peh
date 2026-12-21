import { useEffect, useRef } from 'react';
import { HolafAmbient, type HolafAmbientHandle } from '@holaf/holaf-ambient.js';
import { useTheme } from '@/hooks/useTheme';
import { ambientPalette } from '@/lib/holafTheme';

/**
 * Fond animé discret — brique holaf `ambient` (vendor/holaf/holaf-ambient.js).
 * Le canvas est fourni et positionné par PEH (la brique ne touche pas au CSS) ;
 * la palette est dérivée du thème courant (brique `tokens` + `color`).
 * Rendu léger : mode aurora, résolution interne réduite, 30 fps max.
 */
export function AmbientBackground() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { theme } = useTheme();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let handle: HolafAmbientHandle | null = null;
    try {
      handle = HolafAmbient.create({
        target: canvas,
        mode: 'aurora',
        colors: ambientPalette(),
        density: 5,
        opacity: 0.55,
        blur: 24,
        scale: 0.5,
        fps: 30,
        speed: 0.6,
      });
    } catch {
      // Contexte 2D indisponible : on désactive simplement le décor.
    }
    return () => {
      handle?.destroy();
    };
  }, [theme]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 h-full w-full opacity-20"
    />
  );
}
