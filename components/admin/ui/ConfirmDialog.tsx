'use client';

// The console's ONE confirmation dialog — and the reason it asks for.
//
// Every destructive action (reject, suspend, archive) and every financial override (exemption /
// manual activation, price change, trial extension, a payment with a non-default amount, a backdated
// model price) goes through it with `requireReason`; the API refuses those without a reason.
// Routine actions may use it too, with the reason optional.
//
//   <ConfirmDialog open={open} tone="sensitive" title={tx.suspendTitle}
//                  body={tx.suspendBody(<Name>{office.name}</Name>)}     // any node
//                  confirmLabel={tx.suspend} requireReason
//                  onConfirm={async (reason) => { await api.deactivate({ tenantId, reason }); done(); }}
//                  onClose={close} />
//
//   <ConfirmDialog open … title={tx.recordPayment} tone="financial" requireReason={amountDiffers}
//                  confirmDisabled={!valid} onConfirm={…} onClose={close}>
//     …form fields (Field + sa-input)…                                   // children sit above the reason
//   </ConfirmDialog>
//
// Props
//   open, onClose        controlled; Escape, the X and the Cancel button call onClose (not while busy)
//   title                heading
//   tone                 'default' | 'sensitive' (red confirm, "sensitive action" tag) | 'financial' ("financial change" tag)
//   body                 explanation above the fields
//   children             extra form fields
//   confirmLabel         text of the confirm button
//   requireReason        true: confirm stays disabled until a reason is typed. false: reason optional
//   hideReason           no reason field at all (a routine form)
//   confirmDisabled      the caller's own validation
//   size                 'sm' | 'md' (default) | 'lg'
//   onConfirm(reason)    may be async. While it runs the dialog is busy. If it throws, the error is shown
//                        inside the dialog (worded from the API error) and the dialog stays open.
//                        Close the dialog yourself on success.
//
// <Dialog> is the bare modal (focus trap, Escape, focus returned on close) for anything that is not a
// confirmation:  <Dialog open title onClose footer={…} variant="panel">…</Dialog>
//   variant 'modal' (centred) | 'panel' (a details panel on the inline-end side)

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useAdmin } from '../AdminContext';
import { cx, Icon, usePortalHost, useStableId } from './util';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Dialog({
  open,
  title,
  onClose,
  children,
  footer,
  tag,
  size = 'md',
  variant = 'modal',
  busy,
}: {
  open: boolean;
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** a small label beside the title ("sensitive action") */
  tag?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'modal' | 'panel';
  busy?: boolean;
}) {
  const { t } = useAdmin();
  const host = usePortalHost();
  const box = useRef<HTMLDivElement>(null);
  const titleId = useStableId('sa-dlg');
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  // Focus goes into the dialog when it opens and back to where it was when it closes.
  useEffect(() => {
    if (!open || !host) return;
    const previous = document.activeElement as HTMLElement | null;
    const node = box.current;
    const first =
      node?.querySelector<HTMLElement>('[data-autofocus]') ||
      node?.querySelector<HTMLElement>('.sa-dialog-body ' + FOCUSABLE.split(', ').join(', .sa-dialog-body ')) ||
      node?.querySelector<HTMLElement>(FOCUSABLE);
    (first || node)?.focus();
    return () => previous?.focus?.();
  }, [open, host]);

  if (!open || !host) return null;

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      if (!busyRef.current) closeRef.current();
      return;
    }
    if (e.key !== 'Tab' || !box.current) return;
    const items = Array.from(box.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) => el.offsetParent !== null,
    );
    if (items.length === 0) {
      e.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const current = document.activeElement;
    if (e.shiftKey && (current === first || current === box.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && current === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return createPortal(
    <div
      className={cx('sa-overlay', variant === 'panel' && 'sa-overlay-panel')}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={box}
        className={cx('sa-dialog', `sa-dialog-${size}`, variant === 'panel' && 'sa-dialog-panel')}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <div className="sa-dialog-head">
          <h2 className="sa-dialog-title" id={titleId}>
            {title}
          </h2>
          {tag}
          <button type="button" className="sa-icon-btn sa-dialog-x" onClick={onClose} disabled={busy} aria-label={t.close}>
            <Icon name="fa-xmark" />
          </button>
        </div>
        <div className="sa-dialog-body">{children}</div>
        {footer && <div className="sa-dialog-foot">{footer}</div>}
      </div>
    </div>,
    host,
  );
}

export function ConfirmDialog({
  open,
  title,
  tone = 'default',
  body,
  children,
  confirmLabel,
  requireReason = false,
  hideReason = false,
  confirmDisabled = false,
  size,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: ReactNode;
  tone?: 'default' | 'sensitive' | 'financial';
  body?: ReactNode;
  children?: ReactNode;
  confirmLabel?: string;
  requireReason?: boolean;
  hideReason?: boolean;
  confirmDisabled?: boolean;
  size?: 'sm' | 'md' | 'lg';
  onConfirm: (reason: string) => void | Promise<void>;
  onClose: () => void;
}) {
  const { t, errorText } = useAdmin();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [touched, setTouched] = useState(false);
  const reasonId = useStableId('sa-reason');

  // A dialog that is opened again starts clean.
  useEffect(() => {
    if (open) {
      setReason('');
      setError(null);
      setTouched(false);
      setBusy(false);
    }
  }, [open]);

  const missing = requireReason && !hideReason && !reason.trim();
  const submit = async () => {
    setTouched(true);
    if (missing || confirmDisabled || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const tag =
    tone === 'sensitive' ? (
      <span className="sa-dialog-tag sa-tone-danger">
        <Icon name="fa-shield-halved" /> {t.dialog.sensitive}
      </span>
    ) : tone === 'financial' ? (
      <span className="sa-dialog-tag sa-tone-gold">
        <Icon name="fa-coins" /> {t.dialog.financial}
      </span>
    ) : null;

  return (
    <Dialog
      open={open}
      title={title}
      tag={tag}
      onClose={onClose}
      busy={busy}
      size={size}
      footer={
        <>
          <button type="button" className="sa-btn" onClick={onClose} disabled={busy}>
            {t.cancel}
          </button>
          <button
            type="button"
            className={cx('sa-btn', tone === 'sensitive' ? 'sa-btn-danger' : 'sa-btn-primary')}
            onClick={() => void submit()}
            disabled={busy || confirmDisabled || missing}
            aria-busy={busy}
          >
            {busy ? t.dialog.working : confirmLabel || t.confirm}
          </button>
        </>
      }
    >
      <form
        className="sa-stack"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {body && <div className="sa-dialog-text">{body}</div>}
        {children}
        {!hideReason && (
          <div className="sa-field">
            <label className="sa-field-label" htmlFor={reasonId}>
              {t.dialog.reasonLabel}
              {requireReason && (
                <span className="sa-required" aria-hidden="true">
                  {' '}
                  *
                </span>
              )}
            </label>
            <textarea
              id={reasonId}
              className="sa-textarea"
              rows={2}
              value={reason}
              required={requireReason}
              aria-required={requireReason}
              aria-invalid={touched && missing}
              placeholder={t.dialog.reasonPlaceholder}
              onChange={(e) => setReason(e.target.value)}
              data-autofocus={!children ? '' : undefined}
            />
            <div className="sa-field-hint">{requireReason ? t.dialog.reasonRequired : t.dialog.reasonOptional}</div>
            {touched && missing && (
              <div className="sa-field-error" role="alert">
                {t.dialog.reasonMissing}
              </div>
            )}
          </div>
        )}
        {error !== null && (
          <div className="sa-note sa-note-danger" role="alert">
            <Icon name="fa-triangle-exclamation" />
            <div className="sa-note-text">{errorText(error)}</div>
          </div>
        )}
        {/* lets Enter in a single-line field submit the form */}
        <button type="submit" hidden tabIndex={-1} aria-hidden="true" />
      </form>
    </Dialog>
  );
}
