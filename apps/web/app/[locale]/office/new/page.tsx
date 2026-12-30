// SPDX-License-Identifier: AGPL-3.0-or-later
import { NewDeal } from '@/components/office/Pages';

export default async function Page({ searchParams }: { searchParams: Promise<{ enquiry?: string; customer?: string }> }) {
  const { enquiry, customer } = await searchParams;
  return <NewDeal key={`${enquiry ?? 'new'}:${customer ?? ''}`} enquiryId={enquiry} customerId={customer} />;
}
