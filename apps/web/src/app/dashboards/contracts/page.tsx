import { ContractsListView } from "@/features/contracts/_views/contracts-list-view";
import { parseContractStatus } from "@/features/contracts/contract-sections";

export default async function ContractsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string | string[] }>;
}) {
  const status = parseContractStatus((await searchParams).status);
  // A new status in the URL starts the list again, with its other filters.
  return <ContractsListView key={status ?? "all"} initialStatus={status} />;
}
