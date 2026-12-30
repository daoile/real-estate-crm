// SPDX-License-Identifier: AGPL-3.0-or-later
import { api } from '@/server/runtime-api';

export const dynamic = 'force-dynamic';
export const GET = async () => (await api()).logoFile();
