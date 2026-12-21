/**
 * Déclarations TypeScript pour les briques holaf-lib copiées (pinnées) dans
 * `app/vendor/holaf/` par `holaf-lib/scripts/holaf install`.
 *
 * Les briques sont des modules ES autonomes en JavaScript (zéro dépendance) ;
 * ces déclarations décrivent la surface utilisée par PEH.
 */

declare module '@holaf/holaf-fetch.js' {
  export class HolafFetchError extends Error {
    name: string;
    status: number;
    data: any;
    body: string;
  }

  export interface HolafFetchOptions {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
    timeout?: number;
    retry?: unknown;
    raw?: boolean;
    signal?: AbortSignal;
    on?: Record<string, (...args: unknown[]) => void>;
    [key: string]: unknown;
  }

  export const HolafFetch: {
    version: string;
    request<T = any>(url: string, opts?: HolafFetchOptions): Promise<T>;
    get<T = any>(url: string, opts?: HolafFetchOptions): Promise<T>;
    post<T = any>(url: string, opts?: HolafFetchOptions): Promise<T>;
    put<T = any>(url: string, opts?: HolafFetchOptions): Promise<T>;
    patch<T = any>(url: string, opts?: HolafFetchOptions): Promise<T>;
    delete<T = any>(url: string, opts?: HolafFetchOptions): Promise<T>;
    configure(cfg: { timeout?: number; retry?: unknown }): { timeout?: number; retry?: unknown };
    HolafFetchError: typeof HolafFetchError;
  };
}

declare module '@holaf/holaf-toast.js' {
  export interface HolafToastShowOptions {
    message?: string;
    title?: string;
    type?: 'info' | 'success' | 'warning' | 'error';
    duration?: number;
    id?: string;
    action?: unknown;
    html?: boolean;
    theme?: unknown;
    [key: string]: unknown;
  }

  export const HolafToast: {
    version: string;
    success(message: string, opts?: Record<string, unknown>): unknown;
    error(message: string, opts?: Record<string, unknown>): unknown;
    warning(message: string, opts?: Record<string, unknown>): unknown;
    info(message: string, opts?: Record<string, unknown>): unknown;
    show(opts: HolafToastShowOptions, callOpts?: Record<string, unknown>): unknown;
    hide(idOrCtrl: unknown): void;
    configure(opts: Record<string, unknown>): void;
    setTheme(spec: unknown): void;
    setStyleNonce(nonce: string | null): void;
    getCss(): string;
    themes: {
      register(name: string, vars: Record<string, string>): Record<string, string> | null;
      get(name: string): Record<string, string> | null;
      list(): string[];
      update(name: string, vars: Record<string, string>): Record<string, string> | null;
    };
  };
}

declare module '@holaf/holaf-modal.js' {
  export const HolafModal: {
    version: string;
    open(opts: Record<string, unknown>, callOpts?: Record<string, unknown>): {
      close(value?: unknown): void;
      setTitle(text: string): void;
      setContent(content: unknown): void;
      setBusy(busy: boolean, message?: string): void;
    };
    alert(title: string, message?: string, opts?: Record<string, unknown>): Promise<boolean>;
    confirm(title: string, message?: string, opts?: Record<string, unknown>): Promise<boolean>;
    prompt(title: string, message?: string, opts?: Record<string, unknown>): Promise<string | null>;
    busy(message?: string, opts?: Record<string, unknown>): {
      set(message: string): void;
      close(): void;
    };
    setTheme(spec: unknown): void;
    setStyleNonce(nonce: string | null): void;
    getCss(): string;
    configure(opts: Record<string, unknown>): void;
    themes: {
      register(name: string, vars: Record<string, string>): Record<string, string> | null;
      get(name: string): Record<string, string> | null;
      list(): string[];
      update(name: string, vars: Record<string, string>): Record<string, string> | null;
    };
  };
}

declare module '@holaf/holaf-charts.js' {
  export interface HolafChartHandle {
    el: HTMLElement;
    svg: SVGElement;
    update(next: Record<string, unknown>): void;
    destroy(): void;
    type: string;
    version: string;
  }

  export const HolafCharts: {
    version: string;
    barsStacked(el: HTMLElement, options: Record<string, unknown>): HolafChartHandle;
    barsGrouped(el: HTMLElement, options: Record<string, unknown>): HolafChartHandle;
    stackedArea(el: HTMLElement, options: Record<string, unknown>): HolafChartHandle;
    lines(el: HTMLElement, options: Record<string, unknown>): HolafChartHandle;
    hbars(el: HTMLElement, options: Record<string, unknown>): HolafChartHandle;
    pie(el: HTMLElement, options: Record<string, unknown>): HolafChartHandle;
    defaultFontSizePx: number;
  };
}

declare module '@holaf/holaf-ambient.js' {
  export interface HolafAmbientOptions {
    target: HTMLCanvasElement | string;
    mode?: 'waves' | 'particles' | 'aurora';
    colors?: string[];
    speed?: number;
    density?: number;
    opacity?: number;
    links?: boolean;
    blur?: number;
    grain?: number;
    scale?: number;
    fps?: number;
  }

  export interface HolafAmbientHandle {
    setConfig(partial: Partial<HolafAmbientOptions>): void;
    pause(): void;
    resume(): void;
    destroy(): void;
    getConfig(): Record<string, unknown>;
    VERSION: string;
  }

  export const HolafAmbient: {
    version: string;
    create(opts: HolafAmbientOptions): HolafAmbientHandle;
  };
}

declare module '@holaf/holaf-tokens.js';

interface HolafTokensApi {
  version: string;
  setTheme(presetName: string): { name: string; vars: Record<string, string> } | null;
  setTokens(spec: { name?: string; values: Record<string, string> }): unknown;
  getTheme(): { name: string; vars: Record<string, string> } | null;
  getFamily(): string | null;
  getMode(): string | null;
  listPresets(): string[];
  listFamilies(): string[];
  reset(): void;
}

interface Window {
  HolafTokens?: HolafTokensApi;
}

declare module '@holaf/holaf-icons.js' {
  export const HolafIcons: {
    version: string;
    list(): string[];
    get(name: string): string;
    render(name: string, opts?: { size?: number; class?: string; className?: string }): string;
  };
}

declare module '@holaf/holaf-color.js' {
  export const HolafColor: {
    VERSION: string;
    hexToRgb(hex: string): [number, number, number];
    rgbToHex(r: number, g: number, b: number): string;
    hexToHsl(hex: string): [number, number, number];
    hslToHex(h: number, s: number, l: number): string;
    rgbToHsl(r: number, g: number, b: number): [number, number, number];
    hslToRgb(h: number, s: number, l: number): [number, number, number];
    mix(a: unknown, b: unknown, ratio: number): string;
    lighten(hex: string, amount: number): string;
    darken(hex: string, amount: number): string;
    contrastRatio(a: string, b: string): number;
    readableText(bg: string, dark?: string, light?: string): string;
    generateTheme(accent: string, options?: Record<string, unknown>): Record<string, unknown>;
    generateFamily(accent: string, options?: Record<string, unknown>): Record<string, unknown>;
  };
}
