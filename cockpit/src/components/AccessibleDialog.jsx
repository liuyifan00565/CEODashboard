/*
 * 更新时间: 2026-07-30 16:00:00 CST
 * 更新内容: 弹窗改为按打开顺序入栈：后开的叠在先开的上面，Esc 和 Tab 只由最上层那个响应。
 *          此前两个弹窗同时打开时 z-index 相同、只能靠 DOM 顺序决定层级（后渲染的反而压住了后打开的），
 *          而且两个键盘监听同时生效，一次 Esc 会把两个都关掉。
 */
import { useEffect, useId, useRef, useState } from 'react';

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[href]',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

// 当前打开的弹窗栈（模块级：同一时刻页面上所有 AccessibleDialog 共享）。
const openDialogStack = [];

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
  const tokenRef = useRef({});
  const [stackIndex, setStackIndex] = useState(0);
  onCloseRef.current = onClose;
  lockCloseRef.current = lockClose;

  useEffect(() => {
    if (!open) return undefined;
    const token = tokenRef.current;
    openDialogStack.push(token);
    setStackIndex(openDialogStack.length - 1);
    returnFocusRef.current = document.activeElement;
    const panel = panelRef.current;
    const initialFocus = panel?.querySelector('[data-autofocus]')
      ?? panel?.querySelector(FOCUSABLE_SELECTOR);
    initialFocus?.focus();

    function handleKeyDown(event) {
      // 只有最上层的弹窗响应键盘：否则一次 Esc 会连底下那个一起关掉，
      // 底下那个的 Tab 捕获也会把焦点从上层弹窗里抢回去。
      if (openDialogStack.at(-1) !== token) return;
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
      const at = openDialogStack.indexOf(token);
      if (at !== -1) openDialogStack.splice(at, 1);
      returnFocusRef.current?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="adm-dialog" role="presentation" style={{ '--adm-dialog-z': 100 + stackIndex }}>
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
