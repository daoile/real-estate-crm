// SPDX-License-Identifier: AGPL-3.0-or-later
'use client';
import type { Words } from '@/lib/i18n';
import { SnapLedgerSignIn } from './SnapLedgerSignIn';

export const SignInThere = ({ w, form, next }: { w: Words['link']; form: Words['form']; next: string }) => <SnapLedgerSignIn w={w} form={form} onDone={() => window.location.assign(next)} />;
