import { ChatWidget } from "@/components/widget/chat";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ChatWidget agentId={decodeURIComponent(id)} />;
}
