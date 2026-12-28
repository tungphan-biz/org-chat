import { Info as LucideInfo, Trash2 as LucideTrash2, TriangleAlert as LucideTriangleAlert } from 'lucide-react';
/**
 * ConfirmDialog - Beautiful confirm dialog, replacement for window.confirm()
 *
 * Usage (imperative, anywhere):
 *   import { showConfirm } from '../common/ConfirmDialog';
 *   const ok = await showConfirm({ title: 'Xóa?', message: 'Không thể hoàn tác.' });
 *
 * Usage (as component):
 *   <ConfirmDialog open={open} title="..." message="..." onConfirm={...} onCancel={...} />
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createPortal } from 'react-dom';

// Only the uppermost confirmation handles keyboard actions.
const confirmStack: symbol[] = [];

export type ConfirmVariant = 'danger' | 'warning' | 'info';

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmText?: string;
  cancelText?: string;
  variant?: ConfirmVariant;
}

// ─── Component ────────────────────────────────────────────────────────────────
export function ConfirmDialog({
  open,
  title,
  message,
  confirmText = 'Xác nhận',
  cancelText = 'Hủy',
  variant = 'danger',
  onConfirm,
  onCancel,
}: ConfirmOptions & {
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const dialogToken = useRef(Symbol('orgchat-confirm'));
  const confirmActionRef = useRef(onConfirm);
  const cancelActionRef = useRef(onCancel);
  confirmActionRef.current = onConfirm;
  cancelActionRef.current = onCancel;

  useEffect(() => {
    if (!open) return;
    const token = dialogToken.current;
    confirmStack.push(token);
    const previousFocus = document.activeElement as HTMLElement | null;
    // Focus Cancel by default; capture the previous element before moving focus.
    dialogRef.current?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus({ preventScroll: true });
    const handler = (e: KeyboardEvent) => {
      if (confirmStack[confirmStack.length - 1] !== token || e.defaultPrevented || e.isComposing) return;
      if (e.key === 'Tab') {
        const buttons = Array.from(dialogRef.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') || []);
        if (!buttons.length) return;
        const first = buttons[0], last = buttons[buttons.length - 1];
        const focused = document.activeElement;
        if (e.shiftKey && (focused === first || !dialogRef.current?.contains(focused))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (focused === last || !dialogRef.current?.contains(focused))) {
          e.preventDefault();
          first.focus();
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        cancelActionRef.current();
      } else if (e.key === 'Enter' && !e.repeat) {
        // A focused button must perform its own action (especially Cancel).
        // Never confirm destructive actions while entering text or composing IME.
        const target = e.target as HTMLElement | null;
        if (target?.closest('button, a, input, textarea, select, [contenteditable="true"], [role="button"]')) return;
        e.preventDefault();
        confirmActionRef.current();
      }
    };
    // Capture before background modals can consume Escape and close too.
    window.addEventListener('keydown', handler, true);
    return () => {
      window.removeEventListener('keydown', handler, true);
      const index = confirmStack.lastIndexOf(token);
      if (index >= 0) confirmStack.splice(index, 1);
      previousFocus?.focus?.({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;

  const iconMap: Record<ConfirmVariant, React.ReactNode> = {
    danger: (
      <div className="w-12 h-12 rounded-full bg-red-500/15 flex items-center justify-center flex-shrink-0">
        <LucideTrash2 width="24" height="24" fill="none" strokeWidth="2" className="text-red-400" aria-hidden="true" />
      </div>
    ),
    warning: (
      <div className="w-12 h-12 rounded-full bg-yellow-500/15 flex items-center justify-center flex-shrink-0">
        <LucideTriangleAlert width="24" height="24" fill="none" strokeWidth="2" className="text-yellow-400" aria-hidden="true" />
      </div>
    ),
    info: (
      <div className="w-12 h-12 rounded-full bg-blue-500/15 flex items-center justify-center flex-shrink-0">
        <LucideInfo width="24" height="24" fill="none" strokeWidth="2" className="text-blue-400" aria-hidden="true" />
      </div>
    ),
  };

  const confirmBtnClass: Record<ConfirmVariant, string> = {
    danger:  'bg-red-600 hover:bg-red-700 text-white',
    warning: 'bg-yellow-600 hover:bg-yellow-700 text-white',
    info:    'bg-blue-600 hover:bg-blue-700 text-white',
  };

  return createPortal(
    <div
      className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[11000] p-3"
      onClick={e => { if (e.target === e.currentTarget) onCancel(); }}
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-sm max-h-[calc(100dvh-24px)] flex flex-col overflow-hidden"
        style={{ animation: 'dialogIn 0.15s ease-out' }}
      >
        <div className="px-6 pt-6 pb-5 flex items-start gap-4 min-h-0 overflow-y-auto">
          {iconMap[variant]}
          <div className="flex-1 min-w-0 pt-0.5">
            <h3 className="text-foreground font-semibold text-base leading-snug mb-1">{title}</h3>
            {message && (
              <p className="text-muted-foreground text-sm leading-relaxed whitespace-pre-line">{message}</p>
            )}
          </div>
        </div>
        <div className="flex items-center flex-wrap justify-end gap-2 px-6 py-4 border-t border-border/60 flex-shrink-0">
          <button
            onClick={onCancel}
            className="px-4 py-2 rounded-xl text-sm font-medium text-foreground/80 hover:text-foreground hover:bg-muted transition-colors"
          >
            {cancelText}
          </button>
          <button
            onClick={onConfirm}
            className={`px-5 py-2 rounded-xl text-sm font-semibold transition-colors ${confirmBtnClass[variant]}`}
          >
            {confirmText}
          </button>
        </div>
      </div>

      <style>{`
        @keyframes dialogIn {
          from { opacity: 0; transform: scale(0.95) translateY(4px); }
          to   { opacity: 1; transform: scale(1) translateY(0); }
        }
      `}</style>
    </div>,
    document.body,
  );
}

// ─── Imperative API ───────────────────────────────────────────────────────────

/**
 * showConfirm - Imperative confirm dialog (returns Promise<boolean>)
 * Replaces window.confirm() globally.
 *
 * @example
 * const ok = await showConfirm({ title: 'Xóa tài khoản?', message: 'Không thể hoàn tác.', variant: 'danger' });
 * if (!ok) return;
 */
export function showConfirm(options: ConfirmOptions): Promise<boolean> {
  return new Promise(resolve => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const cleanup = (result: boolean) => {
      root.unmount();
      container.remove();
      resolve(result);
    };

    root.render(
      <ConfirmDialog
        {...options}
        open
        onConfirm={() => cleanup(true)}
        onCancel={() => cleanup(false)}
      />
    );
  });
}

// ─── useConfirm hook ──────────────────────────────────────────────────────────

/**
 * useConfirm - React hook for inline confirm dialog (renders in component tree)
 *
 * @example
 * const { confirm, ConfirmModal } = useConfirm();
 * const ok = await confirm({ title: 'Rời nhóm?', variant: 'warning' });
 * return <div>...{ConfirmModal}</div>;
 */
export function useConfirm() {
  const [state, setState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);

  const confirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    return new Promise(resolve => {
      setState({ ...options, resolve });
    });
  }, []);

  const handleConfirm = useCallback(() => {
    state?.resolve(true);
    setState(null);
  }, [state]);

  const handleCancel = useCallback(() => {
    state?.resolve(false);
    setState(null);
  }, [state]);

  const ConfirmModal = state ? (
    <ConfirmDialog
      {...state}
      open
      onConfirm={handleConfirm}
      onCancel={handleCancel}
    />
  ) : null;

  return { confirm, ConfirmModal };
}

