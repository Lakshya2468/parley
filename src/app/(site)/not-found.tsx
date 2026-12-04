import { NOT_FOUND } from "@/site/registry";
import { SitePageView } from "./view";

export const metadata = { title: "Page not found | Parley", robots: { index: false } };

export default function NotFound() {
  return <SitePageView page={NOT_FOUND} />;
}
