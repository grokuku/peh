import { useMemo } from 'react';
import { HolafIcons } from '@holaf/holaf-icons.js';

/**
 * Enveloppe React de la brique holaf `icons` (vendor/holaf/holaf-icons.js).
 * Rend un <svg> 24×24 trait (currentColor, stroke-width 2) à partir du nom
 * canonique de la brique ; le contenu SVG provient de la brique.
 */

const bodyCache = new Map<string, string>();

function bodyOf(name: string): string {
  const cached = bodyCache.get(name);
  if (cached !== undefined) return cached;
  const svg = HolafIcons.get(name);
  const match = svg.match(/^<svg[^>]*>([\s\S]*)<\/svg>$/);
  const body = match ? match[1] : svg;
  bodyCache.set(name, body);
  return body;
}

export interface HolafIconProps {
  name: string;
  className?: string;
}

export function HolafIcon({ name, className }: HolafIconProps) {
  const body = useMemo(() => bodyOf(name), [name]);
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={24}
      height={24}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      dangerouslySetInnerHTML={{ __html: body }}
    />
  );
}
