'use client';
/** Small pieces the record page's parts share: a badge by what it says, with a test id. */
import * as React from 'react';
import type { ReactNode } from 'react';
import { cn, type BadgeTone } from './ui';

/** What a badge says → its tone. */
export type CrmTone = 'default' | 'success' | 'destructive' | 'warning' | 'secondary';
const TONE: Record<CrmTone, BadgeTone> = { default: 'review', success: 'done', destructive: 'bad', warning: 'action', secondary: 'draft' };

export function ToneBadge({ tone, children, testId, state, status }: {
  tone: CrmTone;
  children: ReactNode;
  testId?: string;
  state?: string;
  status?: string;
}) {
  return (
    <span className={cn('pt-badge', TONE[tone])} data-testid={testId} data-state={state} data-status={status}>
      {children}
    </span>
  );
}

/** A date input's day (YYYY-MM-DD). */
export const isDay = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s);
