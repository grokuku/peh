import { HolafModal } from '@holaf/holaf-modal.js';

/**
 * Boîtes de dialogue modales de PEH — adossées à la brique holaf `modal`
 * (vendor/holaf/holaf-modal.js) : confirmation et saisie impératives
 * (Promise), en remplacement des ConfirmDialog déclaratifs.
 */
export interface ConfirmActionOptions {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

export function confirmAction({
  title,
  description,
  confirmLabel,
  cancelLabel,
  danger,
}: ConfirmActionOptions): Promise<boolean> {
  return HolafModal.confirm(title, description ?? '', {
    danger,
    confirmText: confirmLabel ?? 'Confirmer',
    cancelText: cancelLabel ?? 'Annuler',
  });
}

export interface PromptActionOptions {
  placeholder?: string;
  initial?: string;
  okText?: string;
  cancelText?: string;
}

/** Saisie d'une chaîne : résout `null` si annulé, `""` si validé vide. */
export function promptAction(
  title: string,
  message: string,
  options?: PromptActionOptions,
): Promise<string | null> {
  return HolafModal.prompt(title, message, (options ?? {}) as Record<string, unknown>);
}
