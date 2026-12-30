// SPDX-License-Identifier: AGPL-3.0-or-later
/** The running CRM's answers, for the thin routes under app/. */
import { apiOf, type Api } from './api';
import { crm } from './runtime';

export const api = async (): Promise<Api> => apiOf(await crm());
