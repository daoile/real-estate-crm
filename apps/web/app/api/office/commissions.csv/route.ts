// SPDX-License-Identifier: AGPL-3.0-or-later
import { api } from '@/server/runtime-api';

export const GET = async (r: Request) => (await api()).commissionsCsv(r);
