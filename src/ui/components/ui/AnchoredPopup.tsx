import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { calculatePopupPosition } from './popupPosition';

type Alignment = 'start' | 'end';

interface AnchoredPopupProps {
  /** The button (or other visible control) opening the popup. */
  anchorRef: React.RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
  width?: number;
  align?: Alignment;
  className?: string;
  ariaLabel?: string;
}

/**
 * Shared viewport-aware popup for small menus. Rendered in document.body so a
 * scrolling card, filtered title bar or transformed ancestor cannot clip it.
 * The panel flips above the anchor when needed and remains inside the viewport.
 */
export default function AnchoredPopup({
  anchorRef, open, onClose, children, width = 208, align = 'end', className = '', ariaLabel,
}: AnchoredPopupProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number; maxHeight: number } | null>(null);

  const reposition = useCallback(() => {
    const anchor = anchorRef.current;
    const panel = panelRef.current;
    if (!anchor || !panel) return;
    const next = calculatePopupPosition(
      anchor.getBoundingClientRect(), width, panel.scrollHeight,
      document.documentElement.clientWidth, document.documentElement.clientHeight, align,
    );
    setPosition(prev =>
      prev?.top === next.top && prev.left === next.left && prev.maxHeight === next.maxHeight
        ? prev : next,
    );
  }, [align, anchorRef, width]);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    reposition();
    const onViewportChange = () => reposition();
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    const observer = typeof ResizeObserver === 'undefined'
      ? null : new ResizeObserver(onViewportChange);
    if (panelRef.current) observer?.observe(panelRef.current);
    if (anchorRef.current) observer?.observe(anchorRef.current);
    return () => {
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
      observer?.disconnect();
    };
  }, [open, reposition, anchorRef]);

  useLayoutEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!panelRef.current?.contains(target) && !anchorRef.current?.contains(target)) onClose();
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
        anchorRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onEscape, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onEscape, true);
    };
  }, [open, onClose, anchorRef]);

  if (!open) return null;
  return createPortal(
    <div
      ref={panelRef}
      onClick={event => event.stopPropagation()}
      role="menu"
      aria-label={ariaLabel}
      className={`fixed z-[10020] overflow-y-auto overscroll-contain rounded-xl border border-input bg-card shadow-2xl ${className}`}
      style={{
        top: position?.top ?? 0,
        left: position?.left ?? 0,
        width: `min(${width}px, calc(100vw - 16px))`,
        maxHeight: position?.maxHeight ?? 'calc(100dvh - 16px)',
        visibility: position ? 'visible' : 'hidden',
      }}
    >{children}</div>,
    document.body,
  );
}
