import { useEffect, useId, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { useFocusTrap } from '../../lib/a11y.ts';

interface DetailDrawerProps {
  open: boolean;
  kicker?: React.ReactNode;
  title: string;
  subtitle?: React.ReactNode;
  widthClass?: string;
  footer?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}

export function DetailDrawer({
  open,
  kicker,
  title,
  subtitle,
  widthClass = 'max-w-2xl',
  footer,
  onClose,
  children,
}: DetailDrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useFocusTrap(open, panelRef);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            ref={panelRef}
            tabIndex={-1}
            initial={{ x: 36, opacity: 0.7 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 36, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className={`k-panel-shadow flex h-full w-full ${widthClass} flex-col border-l border-k-border bg-k-surface`}
          >
            <div className="flex items-start justify-between gap-4 border-b border-k-border-subtle px-7 py-5 bg-k-surface-alt/60">
              <div className="min-w-0">
                {kicker && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-k-ink-muted">
                    {kicker}
                  </div>
                )}
                <h2 id={titleId} className="mt-1 text-lg font-semibold tracking-tight text-k-ink truncate">
                  {title}
                </h2>
                {subtitle && <div className="mt-1 text-xs text-k-ink-2">{subtitle}</div>}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close panel"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-k-ink-2 hover:bg-k-hover hover:text-k-ink transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-7 py-6">{children}</div>

            {footer && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-k-border-subtle bg-k-surface-alt/60 px-7 py-4">
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
