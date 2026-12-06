/** The company's contract groups. */
export const CONTRACT_GROUPS_PATH = "/dashboards/contract-groups";

/** One group's overview. */
export function contractGroupHref(groupId: string): string {
  return `${CONTRACT_GROUPS_PATH}/${encodeURIComponent(groupId)}`;
}
