import { Inbox } from "@/components/dashboard/inbox";
export default async function Page({ params }: { params: Promise<{ id?: string[] }> }) {
  const { id } = await params;
  return <Inbox convId={id?.[0] ?? null} />;
}
