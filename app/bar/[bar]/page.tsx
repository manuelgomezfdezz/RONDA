import { Panel } from "@/components/Panel";

export const metadata = { title: "RONDA · Panel del bar" };

export default async function Page({ params }: { params: Promise<{ bar: string }> }) {
  const { bar } = await params;
  return <Panel slug={bar} />;
}
