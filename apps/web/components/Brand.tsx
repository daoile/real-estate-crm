// SPDX-License-Identifier: AGPL-3.0-or-later
import type { PublicAgency } from '@daoile/property';

/** The agency's logo, or its name. */
export function Brand({ agency }: { agency: Pick<PublicAgency, 'name' | 'logo'> }) {
  // eslint-disable-next-line @next/next/no-img-element -- a small file of the agency's own, already the size it is shown at
  return agency.logo ? <img className="logo-img" src={`/brand/logo?v=${agency.logo.version}`} alt={agency.name} /> : <bdi>{agency.name}</bdi>;
}
