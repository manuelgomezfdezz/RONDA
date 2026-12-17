import { OrderApp } from "@/components/OrderApp";

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <OrderApp token={token} />;
}
