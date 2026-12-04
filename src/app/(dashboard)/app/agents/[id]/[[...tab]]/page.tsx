import { AgentPage } from "@/components/dashboard/agent";
export default async function Page({ params }: { params: Promise<{ id: string; tab?: string[] }> }) {
  const { id, tab } = await params;
  return <AgentPage id={decodeURIComponent(id)} tab={tab?.[0] ?? "playground"} />;
}
