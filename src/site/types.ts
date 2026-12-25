import type { ComponentType } from "react";

export type SiteUser = { id: string; name: string; email: string };
export type SiteState = { user: SiteUser | null; needsSetup: boolean };
export type PrimaryAction = { href: string; label: string };
export type PageProps = SiteState & { act: PrimaryAction; base: string };

export type SitePage = {
  path: string;
  slug: string;
  title: string;
  ogTitle?: string;
  description: string;
  section?: string;
  group?: string;
  crumbs?: [string, string][];
  priority?: string;
  updated?: string;
  noindex?: boolean;
  mono?: boolean;
  preloadImage?: { href: string; imageSrcSet: string; imageSizes: string };
  Component: ComponentType<PageProps>;
  schema: Record<string, unknown>[];
};

/** The one action every page offers, by sign-in state. */
export function primaryAction(state: SiteState): PrimaryAction {
  if (state.user) return { href: "/app", label: "Open dashboard" };
  if (state.needsSetup) return { href: "/setup", label: "Set up" };
  return { href: "https://github.com/Lakshya2468/parley", label: "Get the code" };
}
