import { notFound } from "next/navigation";
import { pageByPath } from "@/site/registry";
import { SitePageView, pageMetadata } from "../view";

type Props = { params: Promise<{ slug?: string[] }> };
const find = async ({ params }: Props) => pageByPath("/" + ((await params).slug || []).map(decodeURIComponent).join("/"));

export async function generateMetadata(props: Props) {
  const page = await find(props);
  return page ? pageMetadata(page) : {};
}

export default async function MarketingPage(props: Props) {
  const page = await find(props);
  if (!page) notFound();
  return <SitePageView page={page} />;
}
