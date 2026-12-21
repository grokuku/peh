import '@holaf/holaf-tokens.js';
import { HolafToast } from '@holaf/holaf-toast.js';
import { HolafModal } from '@holaf/holaf-modal.js';
import { HolafColor } from '@holaf/holaf-color.js';
import type { ThemeDefinition } from '@/themes';

/**
 * Thème PEH adossé à la brique holaf `tokens` (HolafTokens 0.6.0).
 *
 * `applyHolafTheme(theme)` :
 *   1. applique le preset `<famille>-<mode>` sur :root (`--holaf-*`) ;
 *   2. projette ces tokens vers les variables CSS consommées par PEH
 *      (Tailwind/shadcn `--background`, `--card`, `--primary`, `--app-*`…)
 *      sous forme de triplets HSL (`H S% L%`) attendus par `hsl(var(--x))` ;
 *   3. aligne les briques `toast` et `modal` sur le même thème.
 */

function holafTokens(): HolafTokensApi {
  const api = window.HolafTokens;
  if (!api) throw new Error('[PEH] brique HolafTokens non chargée');
  return api;
}

/** #rrggbb → "H S% L%" (triplet HSL consommé par hsl(var(--x))). */
function toHslTriplet(hex: string | undefined): string | null {
  if (!hex || !hex.startsWith('#')) return null;
  const [h, s, l] = HolafColor.hexToHsl(hex);
  const round = (n: number) => Math.round(n * 10) / 10;
  return `${round(h)} ${round(s)}% ${round(l)}%`;
}

function setHslVar(el: HTMLElement, name: string, hex: string | undefined): void {
  const triplet = toHslTriplet(hex);
  if (triplet) el.style.setProperty(name, triplet);
}

const THEME_NAME = 'peh-holaf';

export function applyHolafTheme(theme: ThemeDefinition): void {
  const tokens = holafTokens();
  const current = tokens.setTheme(theme.name);
  const v = current?.vars ?? {};

  const surface = v['--holaf-surface'];
  const surfaceElev = v['--holaf-surface-elev'];
  const surfaceRaised = v['--holaf-surface-raised'];
  const surfaceHover = v['--holaf-surface-hover'];
  const border = v['--holaf-border'];
  const text = v['--holaf-text'];
  const textMuted = v['--holaf-text-muted'];
  const accent = v['--holaf-accent'];
  const accentText = v['--holaf-accent-text'];
  const danger = v['--holaf-danger'];
  const dangerText = v['--holaf-danger-text'];

  const isDark = theme.mode === 'dark';
  const borderLight = border && text ? HolafColor.mix(border, text, isDark ? 0.24 : 0.18) : border;
  const textSecondary = text && textMuted ? HolafColor.mix(text, textMuted, 0.45) : textMuted;
  const textFaint = textMuted && surface ? HolafColor.mix(textMuted, surface, 0.35) : textMuted;
  const success = isDark ? '#34d399' : '#15803d';
  const warning = isDark ? '#fbbf24' : '#b45309';
  const purple = accent && danger ? HolafColor.mix(accent, danger, 0.35) : accent;

  const el = document.documentElement;

  // ─── Variables PEH (--app-*) ──────────────────────────────────────────────
  setHslVar(el, '--app-base', surface);
  setHslVar(el, '--app-surface', surfaceElev);
  setHslVar(el, '--app-surface-hover', surfaceHover);
  setHslVar(el, '--app-border', border);
  setHslVar(el, '--app-border-light', borderLight);
  setHslVar(el, '--app-text', text);
  setHslVar(el, '--app-text-secondary', textSecondary);
  setHslVar(el, '--app-text-muted', textMuted);
  setHslVar(el, '--app-text-faint', textFaint);
  setHslVar(el, '--app-accent', accent);
  setHslVar(el, '--app-success', success);
  setHslVar(el, '--app-warning', warning);
  setHslVar(el, '--app-error', danger);
  setHslVar(el, '--app-purple', purple);

  // ─── Variables shadcn/ui ─────────────────────────────────────────────────
  setHslVar(el, '--background', surface);
  setHslVar(el, '--foreground', text);
  setHslVar(el, '--card', surfaceElev);
  setHslVar(el, '--card-foreground', text);
  setHslVar(el, '--popover', surfaceElev);
  setHslVar(el, '--popover-foreground', text);
  setHslVar(el, '--primary', accent);
  setHslVar(el, '--primary-foreground', accentText);
  setHslVar(el, '--secondary', surfaceRaised);
  setHslVar(el, '--secondary-foreground', text);
  setHslVar(el, '--muted', surfaceRaised);
  setHslVar(el, '--muted-foreground', textMuted);
  setHslVar(el, '--accent', accent);
  setHslVar(el, '--accent-foreground', accentText);
  setHslVar(el, '--destructive', danger);
  setHslVar(el, '--destructive-foreground', dangerText);
  setHslVar(el, '--border', border);
  setHslVar(el, '--input', border);
  setHslVar(el, '--ring', accent);

  const radius = v['--holaf-radius'];
  if (radius) el.style.setProperty('--radius', radius);

  el.setAttribute('data-theme', theme.name);

  // ─── Briques toast + modal alignées sur le même thème ────────────────────
  HolafToast.themes.register(THEME_NAME, {
    '--ht-bg': surfaceElev ?? '#171717',
    '--ht-fg': text ?? '#f1f1f6',
    '--ht-border': borderLight ?? '#4a4a4d',
    '--ht-accent-info': accent ?? '#a1a3ff',
    '--ht-accent-success': success,
    '--ht-accent-warning': warning,
    '--ht-accent-error': danger ?? '#f87171',
  });
  HolafToast.setTheme(THEME_NAME);

  HolafModal.themes.register(THEME_NAME, {
    '--hm-bg': surfaceElev ?? '#171717',
    '--hm-bg-secondary': surfaceRaised ?? '#262626',
    '--hm-bg-input': surface ?? '#111111',
    '--hm-text': text ?? '#f1f1f6',
    '--hm-text-secondary': textMuted ?? '#a1a1aa',
    '--hm-border': borderLight ?? '#4a4a4d',
    '--hm-accent': accent ?? '#a1a3ff',
    '--hm-accent-hover': v['--holaf-accent-hover'] ?? accent ?? '#a1a3ff',
    '--hm-accent-text': accentText ?? '#0b0b12',
    '--hm-danger': danger ?? '#f87171',
    '--hm-danger-hover': v['--holaf-danger-hover'] ?? danger ?? '#f87171',
    '--hm-danger-text': dangerText ?? '#0b0b12',
    '--hm-overlay-bg': 'rgba(0, 0, 0, 0.55)',
    '--hm-busy-bg': 'rgba(0, 0, 0, 0.45)',
    ...(radius ? { '--hm-radius': radius } : {}),
  });
  HolafModal.setTheme(THEME_NAME);
}

/** Couleur CSS concrète d'une variable PEH posée sur :root (triplet HSL). */
export function cssVarColor(varName: string): string {
  if (typeof document === 'undefined') return '#808080';
  const raw = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  if (!raw) return '#808080';
  return raw.startsWith('#') || raw.startsWith('hsl') || raw.startsWith('rgb')
    ? raw
    : `hsl(${raw})`;
}

/** Variables --holaf-* actuellement appliquées par la brique tokens. */
export function getAppliedHolafVars(): Record<string, string> {
  return holafTokens().getTheme()?.vars ?? {};
}

/** Palette hex dérivée du thème courant pour le fond animé `ambient`. */
export function ambientPalette(): string[] {
  const v = getAppliedHolafVars();
  const accent = v['--holaf-accent'] || '#808080';
  const danger = v['--holaf-danger'] || accent;
  const name = holafTokens().getTheme()?.name ?? '';
  const isLight = name.endsWith('-light');
  const success = isLight ? '#15803d' : '#34d399';
  const warning = isLight ? '#b45309' : '#fbbf24';
  return Array.from(new Set([
    accent,
    HolafColor.mix(accent, success, 0.5),
    HolafColor.mix(accent, warning, 0.35),
    HolafColor.mix(accent, danger, 0.35),
  ]));
}
