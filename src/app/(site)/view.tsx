// Renders one marketing page inside the site chrome, with its structured data.
import { preload } from "react-dom";
import { SiteHeader, SiteFooter } from "@/site/chrome";
import { SiteScripts } from "@/site/scripts";
import { siteState, siteBase } from "@/site/state";
import { primaryAction, type SitePage } from "@/site/types";

const strip = (o: Record<string, unknown>) => { const { "@context": _c, ...rest } = o; return rest; };

export async function SitePageView({ page }: { page: SitePage }) {
  const [state, base] = await Promise.all([siteState(), siteBase()]);
  const act = primaryAction(state);
  if (page.preloadImage) preload(page.preloadImage.href, { as: "image", imageSrcSet: page.preloadImage.imageSrcSet, imageSizes: page.preloadImage.imageSizes, fetchPriority: "high" });
  const org = { "@context": "https://schema.org", "@type": "Organization", "@id": `${base}/#org`, name: "Parley", url: `${base}/`, logo: `${base}/favicon.svg` };
  const site = { "@context": "https://schema.org", "@type": "WebSite", "@id": `${base}/#site`, name: "Parley", url: `${base}/`, publisher: { "@id": `${base}/#org` } };
  const crumbs = page.crumbs && {
    "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: [["/", "Home"], ...page.crumbs, [page.path, page.title]].map(([h, l], i) => ({ "@type": "ListItem", position: i + 1, name: l, item: base + h })),
  };
  const extra = JSON.parse(JSON.stringify(page.schema).replaceAll("__BASE__", base)) as Record<string, unknown>[];
  const ld = [org, site, crumbs, ...extra].filter(Boolean) as Record<string, unknown>[];
  const graph = JSON.stringify({ "@context": "https://schema.org", "@graph": ld.map(strip) }).replace(/</g, "\\u003c");
  const { Component } = page;
  return (
    <>
      <SiteHeader path={page.path} section={page.section} state={state} />
      <main id="main">
        <Component {...state} act={act} base={base} />
      </main>
      <SiteFooter state={state} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: graph }} />
      <SiteScripts home={page.path === "/"} />
    </>
  );
}

export async function pageMetadata(page: SitePage) {
  const base = await siteBase();
  const url = base + (page.path === "/" ? "/" : page.path);
  return {
    metadataBase: new URL(base),
    title: page.path === "/" ? page.title : `${page.title} | Parley`,
    description: page.description,
    robots: page.noindex ? { index: false, follow: true } : undefined,
    alternates: { canonical: url, types: { "text/plain": [{ url: "/llms.txt", title: "LLM summary" }] } },
    openGraph: { type: "website" as const, siteName: "Parley", title: page.ogTitle || page.title, description: page.description, url, images: [{ url: `${base}/site/og.png`, width: 1200, height: 630 }] },
    twitter: { card: "summary_large_image" as const },
  };
}
