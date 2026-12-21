import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="confirm-dialog-title"
          aria-describedby="confirm-dialog-desc"
          onClick={(e) => {
            if (e.target === e.currentTarget) onCancel();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 4 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="k-panel-shadow w-full max-w-md rounded-2xl border border-k-border bg-k-surface overflow-hidden"
          >
            <div className="flex items-start justify-between gap-4 border-b border-k-border-subtle px-6 py-4">
              <h2 id="confirm-dialog-title" className="text-sm font-semibold text-k-ink">
                {title}
              </h2>
              <button
                type="button"
                onClick={onCancel}
                aria-label="Close confirmation dialog"
                className="rounded-lg p-1 text-k-ink-muted hover:bg-k-surface-alt hover:text-k-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p id="confirm-dialog-desc" className="px-6 py-5 text-[13px] leading-relaxed text-k-ink-2">
              {description}
            </p>
            <div className="flex items-center justify-end gap-2.5 border-t border-k-border-subtle px-6 py-3.5 bg-k-surface-alt/60">
              <button
                type="button"
                onClick={onCancel}
                className="rounded-lg border border-k-border bg-k-surface px-3.5 py-2 text-xs font-medium text-k-ink hover:bg-k-hover transition-colors"
              >
                {cancelLabel}
              </button>
              <button
                type="button"
                onClick={onConfirm}
                className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                  destructive
                    ? 'bg-k-neg text-white hover:opacity-90'
                    : 'bg-k-accent text-white hover:bg-k-accent-hover'
                }`}
              >
                {confirmLabel}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
