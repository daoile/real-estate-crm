// SPDX-License-Identifier: AGPL-3.0-or-later
import { Deal } from '@/components/office/Pages';

export default async function Page({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <Deal key={id} recordId={id} />; }
