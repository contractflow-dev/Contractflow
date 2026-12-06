import { ContractGroupView } from "@/features/contract-groups/_views/contract-groups-view";

export default async function ContractGroupPage({
  params,
}: {
  params: Promise<{ groupId: string }>;
}) {
  const { groupId } = await params;
  return <ContractGroupView groupId={groupId} />;
}
