// SPDX-License-Identifier: AGPL-3.0-or-later
import { notFound } from 'next/navigation';
export const dynamicParams = true;
export default function Missing() { notFound(); }
