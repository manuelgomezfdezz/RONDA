import { MenuApp } from "@/components/MenuApp";

export default async function Page({ params }: { params: Promise<{ bar: string; mesa: string }> }) {
  const { bar, mesa } = await params;
  return <MenuApp bar={bar} table={Number(mesa)} />;
}
