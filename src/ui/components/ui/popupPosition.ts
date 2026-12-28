/** Viewport-aware geometry shared by menu popups; no DOM dependency. */
export type PopupAlign = 'start' | 'end';
export type PopupBounds = { left: number; top: number; right: number; bottom: number };
export type PopupPosition = { top: number; left: number; maxHeight: number };

const EDGE = 8;
const GAP = 6;

export function calculatePopupPosition(
  anchor: PopupBounds,
  desiredWidth: number,
  contentHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  align: PopupAlign,
): PopupPosition {
  const availableWidth = Math.max(0, viewportWidth - EDGE * 2);
  const menuWidth = Math.min(Math.max(0, desiredWidth), availableWidth);
  const maxHeight = Math.max(0, viewportHeight - EDGE * 2);
  const menuHeight = Math.min(Math.max(0, contentHeight), maxHeight);
  const below = viewportHeight - anchor.bottom - GAP - EDGE;
  const above = anchor.top - GAP - EDGE;
  const showAbove = below < Math.min(menuHeight, 220) && above > below;
  const rawTop = showAbove ? anchor.top - GAP - menuHeight : anchor.bottom + GAP;
  const top = Math.max(EDGE, Math.min(rawTop, viewportHeight - EDGE - menuHeight));
  const rawLeft = align === 'end' ? anchor.right - menuWidth : anchor.left;
  const left = Math.max(EDGE, Math.min(rawLeft, viewportWidth - EDGE - menuWidth));
  return { top, left, maxHeight };
}
