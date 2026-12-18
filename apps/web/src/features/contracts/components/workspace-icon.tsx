import type { AssignableContractWorkspace } from "@contractflow/contracts-schema";
import { cn } from "@/lib/utils";
import { workspaceMeta } from "../contract-workspaces";

/** Each workspace's tile: its department colour, softly tinted. */
const TILE: Record<AssignableContractWorkspace, string> = {
  project: "bg-dept-client-pm/15 text-dept-client-pm",
  hse: "bg-dept-hse/15 text-dept-hse",
  finance: "bg-dept-finance/15 text-dept-finance",
};

/**
 * A workspace's icon: plain, sized like the text beside it (lists, the
 * sidebar, the activity log), or `tile`d in its colour where the workspace
 * heads something (cards, page titles). Always beside the workspace's name,
 * so it is decorative.
 */
export function WorkspaceIcon({
  workspace,
  tile = false,
  className,
}: {
  workspace: AssignableContractWorkspace;
  tile?: boolean;
  className?: string;
}) {
  const Icon = workspaceMeta(workspace).icon;
  if (!tile) {
    return (
      <Icon
        aria-hidden="true"
        data-workspace={workspace}
        className={cn("size-4 shrink-0", className)}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      data-workspace={workspace}
      className={cn(
        "grid size-8 shrink-0 place-items-center rounded-xl",
        TILE[workspace],
        className,
      )}
    >
      <Icon className="size-4" />
    </span>
  );
}
