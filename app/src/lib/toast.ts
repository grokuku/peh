import { HolafToast } from '@holaf/holaf-toast.js';

/**
 * Notifications de PEH — adossées à la brique holaf `toast`
 * (vendor/holaf/holaf-toast.js). Le thème est synchronisé avec le thème PEH
 * courant par `syncHolafTheme()` (voir lib/holafTheme.ts).
 */
HolafToast.configure({ position: 'top-right' });

export const toast = {
  success: (message: string, opts?: Record<string, unknown>) => HolafToast.success(message, opts),
  error: (message: string, opts?: Record<string, unknown>) => HolafToast.error(message, opts),
  warning: (message: string, opts?: Record<string, unknown>) => HolafToast.warning(message, opts),
  info: (message: string, opts?: Record<string, unknown>) => HolafToast.info(message, opts),
};
