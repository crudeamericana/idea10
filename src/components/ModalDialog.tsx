import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface ModalDialogProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  wide?: boolean;
  lightDismiss?: boolean;
  children: ReactNode;
  footer?: ReactNode;
}

/**
 * Accessible native <dialog> wrapper following Modern Web Guidance:
 * - Uses showModal() (no manual role="dialog" / aria-modal / focus trap).
 * - Supports closedby="any" with pointerdown/pointerup fallback for WebKit/Safari.
 * - Resets dialog.returnValue on close to prevent stale state leaks.
 */
export function ModalDialog({
  open,
  title,
  subtitle,
  onClose,
  wide = false,
  lightDismiss = true,
  children,
  footer,
}: ModalDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };

    dialog.addEventListener('close', handleClose);

    // Fallback light-dismiss for browsers without <dialog closedby="any"> (e.g., Safari/WebKit).
    let cleanupPointer: (() => void) | undefined;
    if (lightDismiss && !('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const outside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const onDown = (e: PointerEvent) => {
        pressedOutside = outside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && outside(e) && dialog.open) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onDown);
      dialog.addEventListener('pointerup', onUp);
      cleanupPointer = () => {
        dialog.removeEventListener('pointerdown', onDown);
        dialog.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      cleanupPointer?.();
    };
  }, [lightDismiss, onClose]);

  const dialogProps = lightDismiss ? ({ closedby: 'any' } as Record<string, string>) : {};

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      data-wide={wide ? 'true' : undefined}
      {...dialogProps}
    >
      <div
        className="flex items-start justify-between gap-4 border-b px-5 py-3.5"
        style={{ borderColor: 'var(--border-hairline)', background: 'var(--bg-elevated)' }}
      >
        <div className="min-w-0">
          <h1 id={titleId} className="m-0 text-[15px] font-semibold tracking-tight">
            {title}
          </h1>
          {subtitle && (
            <p className="m-0 mt-0.5 text-[12px]" style={{ color: 'var(--ink-muted)' }}>
              {subtitle}
            </p>
          )}
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm shrink-0"
          onClick={() => ref.current?.close()}
          aria-label={`Close ${title}`}
        >
          <X size={15} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-5 py-4">{children}</div>

      {footer && (
        <div
          className="flex items-center justify-end gap-2 border-t px-5 py-3"
          style={{ borderColor: 'var(--border-hairline)', background: 'var(--bg-elevated)' }}
        >
          {footer}
        </div>
      )}
    </dialog>
  );
}
