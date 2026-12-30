'use client';
/**
 * What a website hands its office: its router's link and its addresses. The office is written once for every trade and imports
 * no router; the host's own context may carry more.
 */
import * as React from 'react';
import { createContext, useContext, useMemo, type AnchorHTMLAttributes, type ComponentType, type ReactNode } from 'react';

export type OfficeLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children?: ReactNode };

export interface OfficeHost {
  locale: string;
  /** An address inside the site for a path that starts with `/office`. */
  href: (path: string) => string;
  pathname: string;
  push: (href: string) => void;
  replace: (href: string) => void;
  Link: ComponentType<OfficeLinkProps>;
}

const HostContext = createContext<OfficeHost | null>(null);
export const OfficeHostProvider = HostContext.Provider;
export function useOfficeHost(): OfficeHost {
  const v = useContext(HostContext);
  if (!v) throw new Error('useOfficeHost outside OfficeHostProvider');
  return v;
}

/** The site's own link. */
export function Link(props: OfficeLinkProps) {
  const { Link: Site } = useOfficeHost();
  return <Site {...props} />;
}
export function useOfficeRouter() {
  const { push, replace } = useOfficeHost();
  return useMemo(() => ({ push, replace }), [push, replace]);
}
