/**
 * Where an HSE record opens for the recipient: the HSE workspace for HSE
 * roles, the Project workspace for site staff.
 */
export type NotificationHseWorkspace = "hse" | "project";

/**
 * The record a notification is about, so the web app can link to it. The
 * web app owns its routes: it turns this into a URL.
 */
export type NotificationSubject =
  | { type: "milestone"; id: string }
  | { type: "variation"; id: string }
  | { type: "invoice"; id: string }
  /** A payment is shown on its invoice. */
  | { type: "payment"; id: string; invoiceId: string | null }
  | { type: "incident"; id: string; workspace: NotificationHseWorkspace }
  /** A corrective action belongs to an incident or an inspection finding. */
  | {
      type: "corrective_action";
      id: string;
      incidentId: string | null;
      inspectionId: string | null;
      workspace: NotificationHseWorkspace;
    };

/** One notification for the signed-in member, in the header company. */
export interface WorkflowNotification {
  id: string;
  contractId: string;
  contractReference: string;
  /** The contract activity action that caused it, such as `milestone.submitted`. */
  action: string;
  /** Short, such as "Milestone submitted for your review". */
  title: string;
  /** What happened, as the activity recorded it. */
  body: string;
  /** The recipient has to act (review, approve, verify), not just know. */
  needsAction: boolean;
  subject: NotificationSubject | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationListQuery {
  page?: number;
  limit?: number;
  /** Only unread notifications. */
  unread?: boolean;
}

export interface NotificationUnreadCount {
  unread: number;
  /** Of those, how many ask the recipient to act. */
  needsAction: number;
}
