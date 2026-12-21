/**
 * Catalogue de thèmes PEH — adossé à la brique holaf `tokens` (HolafTokens 0.6.0).
 *
 * Les thèmes ne sont plus définis en dur dans PEH : chaque thème est un preset
 * `<famille>-<mode>` de HolafTokens (6 familles couleur × clair/sombre = 12).
 * `applyHolafTheme()` (lib/holafTheme.ts) applique les vars `--holaf-*` puis les
 * projette vers les variables CSS consommées par Tailwind/shadcn (`--app-*`,
 * `--background`, `--primary`, ...). La famille d'identité `matrix` (Pi-Web)
 * n'est pas proposée dans PEH.
 */

export type ThemeMode = 'light' | 'dark';

export interface ThemeDefinition {
  /** Nom du preset HolafTokens (ex. "turquoise-dark"). */
  name: string;
  family: string;
  mode: ThemeMode;
  label: string;
  description: string;
}

const FAMILIES: { id: string; label: string; description: string }[] = [
  { id: 'turquoise', label: 'Turquoise', description: 'Bleu-vert froid' },
  { id: 'amethyste', label: 'Améthyste', description: 'Violet' },
  { id: 'corail', label: 'Corail', description: 'Rose-rouge' },
  { id: 'ambre', label: 'Ambre', description: 'Orange chaud' },
  { id: 'emeraude', label: 'Émeraude', description: 'Vert' },
  { id: 'neutre', label: 'Neutre', description: 'Gris' },
];

export const THEMES: ThemeDefinition[] = FAMILIES.flatMap((family) => [
  {
    name: `${family.id}-dark`,
    family: family.id,
    mode: 'dark' as const,
    label: `${family.label} sombre`,
    description: family.description,
  },
  {
    name: `${family.id}-light`,
    family: family.id,
    mode: 'light' as const,
    label: `${family.label} clair`,
    description: family.description,
  },
]);

export const DEFAULT_THEME = 'turquoise-dark';

/** Anciens thèmes PEH figés (5) → preset HolafTokens le plus proche. */
export const LEGACY_THEME_MIGRATIONS: Record<string, string> = {
  nord: 'turquoise-dark',
  gruvbox: 'ambre-dark',
  dracula: 'amethyste-dark',
  catppuccin: 'amethyste-dark',
  solarized: 'turquoise-dark',
};
