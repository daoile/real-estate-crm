// SPDX-License-Identifier: AGPL-3.0-or-later
import { Listing } from '@/components/office/Listing';

export default async function Page({ params }: { params: Promise<{ ref: string }> }) { const ref = decodeURIComponent((await params).ref).toUpperCase(); return <Listing key={ref} itemRef={ref} />; }
