import { Settings } from "@/components/dashboard/settings";
export default async function Page({ params }: { params: Promise<{ section?: string[] }> }) {
  const { section } = await params;
  return <Settings section={section?.[0] ?? "general"} />;
}
