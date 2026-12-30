'use client';
/**
 * The office's primitives: pill buttons, callouts, badges, fields. Plain elements with pt- classes (office.css reads the
 * site's colours from --pt-*); no CSS framework.
 */
import * as React from 'react';
import { Link } from './host';
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';

export const cn = (...xs: Array<string | false | null | undefined | 0>): string => xs.filter(Boolean).join(' ');

export type ButtonVariant = 'primary' | 'outline' | 'quiet' | 'sky' | 'danger';

function buttonClass(variant: ButtonVariant, size: 'sm' | 'md', wide: boolean | undefined, className?: string): string {
  if (variant === 'primary') return cn('button', size === 'sm' && 'sm', wide && 'wide', className);
  return cn('pt-btn', variant !== 'outline' && variant, size === 'sm' && 'sm', wide && 'wide', className);
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  wide?: boolean;
}

export function Button({ variant = 'primary', size = 'md', wide, className, type = 'button', ...rest }: ButtonProps) {
  return <button type={type} className={buttonClass(variant, size, wide, className)} {...rest} />;
}

/** A link with a button's look (an address in the site: next/link). */
export function LinkButton({ href, variant = 'primary', size = 'md', wide, className, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string;
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  wide?: boolean;
}) {
  return <Link href={href} className={buttonClass(variant, size, wide, className)} {...rest}>{children}</Link>;
}

export type Tone = 'info' | 'warn' | 'bad' | 'ok';

export function Callout({ tone = 'info', className, children, ...rest }: { tone?: Tone; className?: string; children: ReactNode } & Omit<React.HTMLAttributes<HTMLDivElement>, 'children'>) {
  return (
    <div className={cn('pt-callout', tone !== 'info' && tone, className)} role={tone === 'bad' ? 'alert' : undefined} {...rest}>
      <div>{children}</div>
    </div>
  );
}

export type BadgeTone = 'draft' | 'review' | 'action' | 'zone' | 'done' | 'bad' | 'soon' | 'plain';

export function Badge({ tone, children }: { tone?: BadgeTone; children: ReactNode }) {
  return <span className={cn('pt-badge', tone, tone === 'zone' && 'plain')}>{children}</span>;
}

export function Spinner() {
  return <span className="pt-spinner" aria-hidden="true" />;
}

/** A labelled field: the label row (with "optional" when it is), the control, a hint, the field's own error. */
export function Field({ id, label, optional, hint, error, invalid, children, className }: {
  id: string;
  label: ReactNode;
  optional?: string;
  hint?: ReactNode;
  error?: string | null;
  invalid?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('pt-field', (invalid || !!error) && 'is-bad', className)}>
      <label className="pt-field-label" htmlFor={id}>
        {label}
        {optional ? <span className="pt-optional">({optional})</span> : null}
      </label>
      {children}
      {hint ? <span className="pt-hint">{hint}</span> : null}
      {error ? <span className="pt-field-error">{error}</span> : null}
    </div>
  );
}

export function Input({ invalid, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return <input className={cn('pt-input', invalid && 'is-bad', className)} aria-invalid={invalid || undefined} {...rest} />;
}

export function Textarea({ invalid, className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }) {
  return <textarea className={cn('pt-input', invalid && 'is-bad', className)} aria-invalid={invalid || undefined} {...rest} />;
}

export function Select({ invalid, className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }) {
  return <select className={cn('pt-input', invalid && 'is-bad', className)} aria-invalid={invalid || undefined} {...rest}>{children}</select>;
}

/** A tick box with its words (the terms, a multiselect option). */
export function Tick({ id, checked, onChange, children, disabled }: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className="pt-tick" htmlFor={id}>
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

/** Nothing to show — a quiet line in a card, or a page's centred note. */
export function Empty({ title, big, children }: { title: string; big?: boolean; children?: ReactNode }) {
  if (!big) return <p className="pt-small">{title}</p>;
  return (
    <div className="pt-empty">
      <div className="pt-big-ico" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
      </div>
      <h2>{title}</h2>
      {children}
    </div>
  );
}

/** A page's head: the eyebrow, the title, the lead, an action at its end. */
export function PageHead({ eyebrow, title, lead, action }: { eyebrow?: string; title: string; lead?: ReactNode; action?: ReactNode }) {
  return (
    <div className="pt-pagehead">
      <div>
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <h1>{title}</h1>
        {lead ? <p className="pt-lead">{lead}</p> : null}
      </div>
      {action ?? null}
    </div>
  );
}

export function Icon({ name }: { name: 'check' | 'clock' | 'mail' | 'building' | 'team' | 'search' | 'doc' | 'pin' | 'x' }) {
  const d: Record<typeof name, ReactNode> = {
    check: <path d="M20 6 9 17l-5-5" />,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
    building: <><path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16" /><path d="M16 9h2a2 2 0 0 1 2 2v10M8 7h4M8 11h4M8 15h4M2 21h20" /></>,
    team: <><circle cx="9" cy="8" r="3.2" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" /><circle cx="17" cy="9" r="2.6" /><path d="M16 14.2c2.9.3 5 2.6 5 5.8" /></>,
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></>,
    doc: <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h6" /></>,
    pin: <><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></>,
    x: <path d="M6 6l12 12M18 6 6 18" />,
  };
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d[name]}</svg>
  );
}

/** Something on its way: the spinner and, once the words are here, what it is. */
export function Loading({ label }: { label: string }) {
  return <p className="pt-loading" role="status"><Spinner /> {label}</p>;
}
