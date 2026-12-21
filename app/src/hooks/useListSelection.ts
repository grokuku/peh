import { useState, useCallback, useMemo } from 'react';

/**
 * Desktop-style multi-selection for a list:
 * - plain click: select only this item
 * - Ctrl/Cmd+click: toggle one item
 * - Shift+click: select the range from the last anchor
 * - Ctrl/Cmd+Shift+click: add the range to the current selection
 * Plus select-all / clear helpers.
 */
export function useListSelection(itemIds: string[]) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [anchorId, setAnchorId] = useState<string | null>(null);

  const select = useCallback((id: string, e?: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }) => {
    const shift = !!e?.shiftKey;
    const toggle = !!e?.ctrlKey || !!e?.metaKey;

    if (shift && anchorId != null) {
      const anchorIndex = itemIds.indexOf(anchorId);
      const targetIndex = itemIds.indexOf(id);
      if (anchorIndex >= 0 && targetIndex >= 0) {
        const [from, to] = anchorIndex <= targetIndex ? [anchorIndex, targetIndex] : [targetIndex, anchorIndex];
        const range = itemIds.slice(from, to + 1);
        setSelected((prev) => {
          if (!toggle) return new Set(range);
          const next = new Set(prev);
          range.forEach((rid) => next.add(rid));
          return next;
        });
        return;
      }
    }

    if (toggle) {
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
      setAnchorId(id);
      return;
    }

    setSelected(new Set([id]));
    setAnchorId(id);
  }, [itemIds, anchorId]);

  const allSelected = itemIds.length > 0 && itemIds.every((id) => selected.has(id));

  const toggleSelectAll = useCallback(() => {
    setSelected((prev) => {
      if (itemIds.length > 0 && itemIds.every((id) => prev.has(id))) {
        return new Set();
      }
      return new Set(itemIds);
    });
  }, [itemIds]);

  const clearSelection = useCallback(() => {
    setSelected(new Set());
    setAnchorId(null);
  }, []);

  const selectedIds = useMemo(() => Array.from(selected), [selected]);

  return {
    selected,
    selectedIds,
    selectedCount: selected.size,
    allSelected,
    isSelected: (id: string) => selected.has(id),
    select,
    toggleSelectAll,
    clearSelection,
  };
}
