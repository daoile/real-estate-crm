// SPDX-License-Identifier: AGPL-3.0-or-later
import { api } from '@/server/runtime-api';

export const GET = async (r: Request, { params }: { params: Promise<{ ref: string; id: string }> }) => { const { ref, id } = await params; return (await api()).listingPhoto(r, decodeURIComponent(ref), id); };
