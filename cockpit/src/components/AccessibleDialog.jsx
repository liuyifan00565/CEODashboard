import { useEffect, useId, useRef } from 'react';

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[href]',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export default function AccessibleDialog({
  open,
  title,
  description = '',
  onClose,
  closeLabel = '关闭',
  lockClose = false,
  className = '',
  children,
}) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef(null);
  const returnFocusRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const lockCloseRef = useRef(lockClose);
  onCloseRef.current = onClose;
  lockCloseRef.current = lockClose;

  useEffect(() => {
    if (!open) return undefined;
    returnFocusRef.current = document.activeElement;
    const panel = panelRef.current;
    const initialFocus = panel?.querySelector('[data-autofocus]')
      ?? panel?.querySelector(FOCUSABLE_SELECTOR);
    initialFocus?.focus();

    function handleKeyDown(event) {
      if (event.key === 'Escape' && !lockCloseRef.current) {
        event.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== 'Tab' || !panel) return;
      const focusable = Array.from(panel.querySelectorAll(FOCUSABLE_SELECTOR));
      if (!focusable.length) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      returnFocusRef.current?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="adm-dialog" role="presentation">
      {!lockClose && (
        <button className="adm-dialog__mask" type="button" aria-label={closeLabel} onClick={onClose} />
      )}
      {lockClose && <div className="adm-dialog__mask" aria-hidden="true" />}
      <section
        className={`adm-dialog__panel ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        ref={panelRef}
        tabIndex={-1}
      >
        <header className="adm-dialog__header">
          <div>
            <h2 id={titleId}>{title}</h2>
            {description && <p id={descriptionId}>{description}</p>}
          </div>
          {!lockClose && (
            <button className="adm-icon-button" type="button" onClick={onClose} aria-label={closeLabel}>×</button>
          )}
        </header>
        {children}
      </section>
    </div>
  );
}
