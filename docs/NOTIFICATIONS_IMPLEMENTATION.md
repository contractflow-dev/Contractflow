# Notifications: implementation plan

People find out that something needs them, or that something they did was
decided, without checking every contract. A milestone submitted for approval
tells the Client Project Manager; an approved invoice tells the contractor's
finance team. Notifications appear in the header bell and on a Notifications
page, and later by email.

*Written 9 December 2026 against `main` at `1a27e43`.*

## Where things stand

| Piece | State |
| --- | --- |
| `activity_log` | Records who did what on a contract, in the same transaction as the change, for nearly every workflow (see `AUDIT_LOG.md`). This is the source the notifications are built from. |
| `notification` table | Created by `CreateDomainSchema` and indexed, but **nothing writes it and no endpoint reads it**. `Notification` entity and `NotificationRepository.findPageForRecipient` exist, unused. |
| Header bell | `company-notification-bell.tsx` builds its items each time from three sources: incoming contract invitations, "verify your company email", and contracts ending soon. No read state and no history. It polls only for Company Administrators. |
| Email | `MailService` sends account and invitation emails only. Nothing is emailed for workflow events. |

The `notification` table can't be used as it is:

- `read_at` and `sent_at` are `NOT NULL`, so an unread notification can't be stored.
- It has no company: a person who belongs to two companies would see one company's notifications while working in the other.
- `channel` and `status` describe one delivery, so one event sent in the app and by email would need two rows with the same text.
- Nothing stops one activity entry from notifying the same person twice.

## Decisions

| # | Decision | Source |
| --- | --- | --- |
| 1 | In-app notifications come first. Email comes in Stage 4. SMS and push are out of scope. | Plan |
| 2 | Notifications are generated from `activity_log` entries, after commit, by one dispatcher. No workflow service changes. | Plan, engineering rules "Side effects run after commit" |
| 3 | A notification goes to **the people who must act next**, and to **the author when their item is decided**. Not to everyone on the contract. | Plan |
| 4 | Recipients are people with an **active role in the relevant workspace on the relevant party** at the time of the event. Company Administrators are notified only for company-level decisions (party invitations, a variation's second approval). | Plan, engineering rules §3 |
| 5 | The person who acted is never notified of their own action. A person with two matching roles gets one notification. | Plan |
| 6 | A notification is shown only while its reader can still see the contract. Losing a role hides the notifications for that contract; nothing is deleted. | Plan |
| 7 | A notification's title comes from a fixed template per action, with the contract reference only. Its body is the activity entry's system-written summary (references and record names), never a reason or other text a person typed. The link opens the record, which shows the rest under its own access rules. | Plan |
| 8 | Daily site logs, document downloads and edits to drafts don't notify. They are frequent and need no action. | Product owner to confirm |
| 9 | Read notifications are deleted after 90 days and unread ones after 180. | Product owner to confirm |
| 10 | The existing bell items (invitations, verify email, ending soon) stay. They are reminders, computed when the bell opens, and sit below the stored notifications. | Plan |

Decisions 3 to 10 are open to change before Stage 1 starts.

## What notifies whom

"Client" is the awarding party, "contractor" the awarded party. Roles are
`EClientContractRole` and `EContractorContractRole`. Each recipient list
leaves out the person who acted (decision 5).

### Project workspace

| Action | Notifies | Title (example) |
| --- | --- | --- |
| `milestone.submitted`, `milestone.resubmitted` | Client Project Manager | CTR-014: "Foundations, section A" is waiting for your approval |
| `milestone.approved`, `milestone.partially_approved`, `milestone.rejected` | Contractor Project Lead | CTR-014: "Foundations, section A" was approved |
| `stage.status_changed` (put on hold, resumed) | Contractor Project Lead | CTR-014: Earthworks was put on hold |
| `variation.submitted`, `variation.resubmitted`, `variation.withdrawn` | Client Project Manager | CTR-014: Variation VAR-003 is waiting for your review |
| `variation.information_requested`, `variation.approved`, `variation.rejected` | Contractor Project Lead | CTR-014: More information was requested on VAR-003 |
| `variation.second_approval_requested` | Client Company Administrators | CTR-014: VAR-003 needs a second approval |

### Finance workspace

| Action | Notifies | Title (example) |
| --- | --- | --- |
| `invoice.submitted` | Client Finance Officer and Finance Director | CTR-014: Invoice INV-007 is waiting for certification |
| `invoice.certified`, `invoice.rejected` | Contractor Finance Officer and Finance Director | CTR-014: Invoice INV-007 was certified |
| `payment.recorded` | Client Finance Director | CTR-014: Payment PAY-004 is waiting for your approval |
| `payment.approved` | Contractor Finance Officer and Finance Director, and the client member who recorded it | CTR-014: Payment PAY-004 was approved |
| `payment.rejected` | The client member who recorded it | CTR-014: Payment PAY-004 was rejected |
| `payment.receipt_confirmed` | Client Finance Officer and Finance Director | CTR-014: The contractor confirmed receiving PAY-004 |

### HSE workspace

| Action | Notifies | Title (example) |
| --- | --- | --- |
| `incident.reported` | Contractor HSE Officer and HSE Manager, client HSE Manager | CTR-014: Incident INC-002 was reported |
| `incident.submitted_for_closure` | Client HSE Manager | CTR-014: INC-002 is waiting for closure |
| `incident.closed`, `incident.returned` | Contractor HSE Officer and HSE Manager | CTR-014: INC-002 was returned |
| `corrective_action.raised` | Contractor HSE Officer and HSE Manager | CTR-014: A corrective action was raised on INC-002 |
| `corrective_action.completed` | Client HSE Manager | CTR-014: A corrective action is waiting for verification |
| `corrective_action.verified`, `corrective_action.returned` | Contractor HSE Officer and HSE Manager | CTR-014: A corrective action was returned |
| `inspection.completed` | The other party's HSE Officer and HSE Manager | CTR-014: Inspection INS-005 was completed |

Inspections can be run by either side ("the side that ran the
inspection"), so "the other party" is worked out from the inspection.

### Contract-wide

| Action | Notifies | Title (example) |
| --- | --- | --- |
| `contract.status_transitioned` | Everyone with a role on the contract, both parties | CTR-014 was suspended |
| `contract.role_assigned` | The person given the role | You're now Finance Officer on CTR-014 |
| `contract.party_invitation_accepted`, `contract.party_invitation_rejected` | The inviting company's Company Administrators | Coastline Builders accepted your invitation to CTR-014 |

All other actions don't notify. They are listed in one place, the
catalogue (Stage 1), so a test can check that every action in
`CONTRACT_ACTIVITY_ACTIONS` is either notified or deliberately not.

## How it works

```
workflow service ──(transaction)──▶ activity_log row
                                         │
                       NotificationDispatcher (every 10 s, one instance)
                          reads new rows in id order from its cursor
                                         │
              catalogue: action ─▶ who must hear about it (roles, party)
                                         │
     contract module port: resolve those roles to people on that contract
                                         │
                       notification rows (one per person), cursor moved
                                 in one short transaction
```

- **The source is `activity_log`.** Every workflow already writes there in the
  same transaction as the change, so a notification exists only for an action
  that really happened. No workflow service changes.
- **The dispatcher runs after commit.** It reads entries the transaction has
  already committed, so it follows "side effects run after commit" without
  adding a send step to eight services.
- **One instance at a time.** The dispatcher takes a Postgres advisory lock
  (`pg_try_advisory_xact_lock`) for each run, so several API instances never
  process the same rows. It runs on a `setInterval` started in
  `onModuleInit` and cleared in `onModuleDestroy`, so no new dependency.
  `@nestjs/schedule` would also work but needs approval (engineering rules
  "New dependencies").
- **Cursor.** A one-row `notification_dispatch_state` table holds the last
  processed `activity_log.id`. ULIDs sort by time, but two transactions can
  commit out of order. Each run therefore reads only entries older than 30
  seconds, and a unique key on `(activity_log_id, recipient_user_id)` makes a
  re-read harmless.
- **Recipients go through a port.** Role assignments belong to the contract
  module. The cross-cutting module asks through `INotificationRecipientResolver`
  (`{ contractId, partyType, roles, workspace }` → user and company pairs). It
  never reads `contract_role_assignment` itself (engineering rules §9.3).
- **Templates.** Titles are built from the action and the affected record's
  reference, which the resolver loads by `entityId`. Older entries whose
  `entityId` is a random UUID (before `ActivityLogAuditFields1793700000000`)
  are skipped: the cursor starts at deployment, so they are never read.
- **A failure doesn't stop the queue.** A failure on one entry is logged with
  its id and the cursor moves on. Notifications are a convenience, and the
  record and its activity entry are already saved.

## Stages

Each stage is its own PR.

### Stage 1: Store notifications (API)

**Database:** migration `NotificationsInbox`.

- Check first that `notification` is empty, and stop with a clear message if
  it isn't (engineering rules "Migration safety"). Nothing writes it today.
- Reshape the table into an inbox:

| Column | Change |
| --- | --- |
| `company_id` | **Add**, `varchar(26) NOT NULL`, FK `company` `ON DELETE CASCADE`. The recipient's company. |
| `activity_log_id` | **Add**, `varchar(26) NOT NULL`, FK `activity_log`. Unique with `recipient_user_id`. |
| `action` | **Add**, `varchar(100) NOT NULL`. Replaces `notification_type`, using the activity action names. |
| `workspace` | **Add**, nullable. Lets the web build the link and check workspace access. |
| `read_at` | **Make nullable.** Null means unread. |
| `notification_type`, `channel`, `status`, `sent_at` | **Drop**, with their enum types. Email deliveries get their own table in Stage 4. |

- Add the index `(recipient_user_id, company_id, created_at DESC)` and a
  partial index on the same columns `WHERE read_at IS NULL`, for the unread
  count.
- Add the table `notification_dispatch_state (id smallint PRIMARY KEY CHECK (id = 1), last_activity_log_id varchar(26), updated_at)`, seeded with the newest
  `activity_log.id` at migration time.

**Shared schema:** the `NotificationItem` response type. **API:** a `NOTIFIED_ACTIONS` map from activity action to
`{ party: 'client' | 'contractor' | 'other' | 'all', roles, alsoNotify?:
'author' | 'recorder' | 'subject' | 'companyAdmins' }`, plus the
`NotificationItem` response type. A spec checks every
`CONTRACT_ACTIVITY_ACTIONS` value is either in the map or in
`NOT_NOTIFIED_ACTIONS`.

**API, cross-cutting module:**

- `NotificationDispatcher` as described above, with this stage's catalogue
  covering the **Project workspace and contract-wide** rows only.
- `INotificationRecipientResolver`, implemented in the contract module and
  exported through its module's providers.
- `NotificationController` at `company/notifications` (`X-Company-Id`; the
  user comes from the session):
  - `GET /` (`page`, `limit` ≤ 50, `unread`): the reader's own notifications in that company, newest first.
  - `GET /unread-count`: `{ count }`, cheap enough to poll.
  - `POST /:id/read` and `POST /read-all`: idempotent, and only on the reader's own rows. Someone else's id answers 404.
- Reads apply decision 6 through the existing contract visibility scope, so
  a notification for a contract the reader can no longer see is neither listed
  nor counted.

**Tests:**

- Catalogue coverage, as above.
- Recipient rules: the actor is left out, two roles give one notification, and the other party's roles are never used where the catalogue says one side.
- Dispatcher: the cursor moves; a re-run creates no duplicates; entries younger than 30 seconds wait; one failing entry doesn't block the rest; only one instance runs at a time.
- Controller: someone else's notification answers 404; another company's notifications are never listed; losing the role hides them.
- Integration: a milestone submission produces one notification for the Client Project Manager.

**As built (9 December 2026, `feature/notifications-stage-1`):**

- **The catalogue lives in the API**, in
  `cross-cutting/notifications/notification-catalogue.ts`, not the shared
  schema. The web app doesn't need it: a notification carries its action,
  workspace and record, so links are built the way the activity timeline
  builds them. It sits outside `services/` so that `activity-actions.spec.ts`
  doesn't count its action names as written.
- **The body is the entry's own `summary`.** It is system-written with
  references and record names, never the `reason`. Only the title is a new
  template.
- **`contract.role_revoked` doesn't notify.** The person loses access, so
  decision 6 would hide the notification at once.
- **Reads go through `ContractPortfolioService.findVisible`.** That service
  is already exported, so the inbox keeps only contracts the reader may see
  without a new contract-module read. Recipients come from the new
  `ContractNotificationRecipientService`.
- **The old enum types are kept.** `notification_channel_enum` and
  `notification_status_enum` stay because the migration recovery planner
  checks that `CreateDomainSchema`'s types exist.
- **Expired notifications are deleted by the dispatcher**, at most once an
  hour per instance.
- **New setting:** `NOTIFICATION_DISPATCH_INTERVAL_MS` (default `10000`, `0`
  turns it off).

### Stage 2: Bell and Notifications page (web)

- `notificationsApi` (RTK Query): the list, the unread count (polling every
  60 s with `skipPollingIfUnfocused`, for every member, not only
  administrators), and mark-read and mark-all-read, which invalidate both.
- **Bell:**
  - The unread count as its badge.
  - The 5 newest notifications, unread ones marked.
  - The existing reminders under a "Reminders" heading.
  - "Mark all as read" and "See all".
  - Opening a notification marks it read and follows its link.
- **`/dashboards/notifications`:** a `DataList` (PR #99) with Unread and All tabs, pagination, and an empty state that tells new users what will appear there.
- **Links** are built like the activity timeline's (`activityDestination` in
  `contract-activity.tsx`), from the action, contract and record. They are
  never taken from stored text.
- **Accessibility:** the badge reads "3 unread notifications", and a new
  notification is announced politely, at most once per poll.

**As built (9 December 2026, `feature/notifications-stage-2`):**

- **The bell:**
  - It is shown to every member. Its badge counts unread notifications plus reminders, and its label says both in words ("Notifications, 3 unread, 1 reminder").
  - It lists the 5 newest notifications, then the reminders (administrators only) under "Reminders", then "See all notifications".
  - The unread count is polled every 60 s while the tab is in focus. When it grows, the preview refreshes and a polite live region announces it once.
- **The page** (`/dashboards/notifications`) has Unread and All views, pagination, and "Mark all as read". Each unread notification also has its own "Mark as read" button.
- **The list markup is local to the page** rather than `DataList`, so this stage doesn't depend on PR #99. It can move to `DataList` once that merges.
- **Links:** `notificationHref` (`features/notifications/notification-links.ts`) opens milestones and variations on their own pages, stage changes on the stages list, and everything else on the contract.

### Stage 3: Finance, HSE and the rest of the catalogue

- Add the Finance and HSE rows, and the party invitation rows. They need the
  resolver to load invoice, payment, incident, corrective action and
  inspection references, and the recorder and author for `alsoNotify`.
- Add tests for each row.

**As built (9 December 2026, `feature/notifications-stage-3`):**

- **The rows** are those in "What notifies whom". Titles use the contract
  reference only (decision 7), so the resolver loads no record references.
- **Several rules per action.** A rule's `recipients` may be a list, whose
  people are combined and de-duplicated. `payment.approved` tells contractor
  finance and the member who recorded the payment.
- **New recipient kinds:**
  - `earlierActor`: whoever last did one of the named actions to the same record, read from `activity_log` inside the run (under a savepoint, so a failure skips only that entry). It finds the recorder for `payment.approved` and `payment.rejected`.
  - `target` takes a metadata key. `corrective_action.raised` also tells the member it is assigned to, from the new `assignedToCompanyUserId` in the entry's metadata.
  - `side: 'other'`: the party that isn't the acting company. It covers `inspection.completed` (either side runs inspections) and the answers to party invitations (the inviting company's administrators).
- **Where a named person opens the record.** An assignee may hold only a Project role (site staff, who see incidents in the Project workspace). For people named by the entry, `ContractNotificationRecipientService.openingWorkspace` stores the workspace they can enter. Role-based recipients keep the entry's workspace.
- **Links:**
  - Invoices and inspections open on their own page, and incidents in the stored workspace.
  - Payments open the payments list, and corrective actions the corrective-actions list (or the Project incidents list for site staff). A notification names only its own record, not its invoice, incident or inspection.
- **Fixed on the way:**
  - Variation links matched `variation`, but variations are recorded as `contract_variation`, so they opened the contract. They now open the variation, and a second approval opens the Company Administrators' approval page.
  - `contract.created` and `contract.updated` (added after Stage 1) are now listed as not notified, so the catalogue coverage test passes again.

### Stage 4: Email

- Add the table `notification_delivery (notification_id, channel 'email', status, attempts, sent_at, error)`.
- The dispatcher queues an email for each new notification whose action is
  email-enabled. A separate after-commit sender sends them through
  `MailService` with a new template, retrying up to three times.
- Emails go only to verified addresses. Each email links to the record and to
  the reader's notification settings.
- **Preferences:**
  - A per-user setting on the profile page, "Email me about", with groups Project, Finance, HSE and Contract.
  - Defaults: on for actions that wait for the reader (submitted, waiting for approval), off for outcomes.
  - In-app notifications can't be turned off.
- Optional, later: a daily digest instead of single emails.

## Risks

| Risk | Mitigation |
| --- | --- |
| Too many notifications, so people ignore them | Only actions that need the reader, or that decide their own work (decision 3). Daily logs and drafts are left out (decision 8). |
| A notification shows something about another party the reader shouldn't see | Fixed templates with references only, no reasons or free text (decision 7). A read-time visibility check (decision 6). Links open the record through its own guarded API. |
| Two API instances create duplicates | An advisory lock per run, and a unique key `(activity_log_id, recipient_user_id)`. |
| Commits arrive out of ULID order, so the dispatcher skips one | Entries are read only after 30 seconds, and the unique key makes overlap harmless. |
| The dispatcher falls behind or stops | It logs each run's count and lag. The unread-count endpoint keeps working. A health check reports the cursor's age. |
| The unread count is polled by every member | One indexed count per minute per open tab, on a partial index. |

## Decisions needed before Stage 1

1. Confirm decision 8 (no notifications for daily site logs).
2. Confirm decision 9 (retention).
3. Should a contract status change notify everyone on the contract, or only the other party's lead roles?
4. Should email (Stage 4) be on by default for "waiting for you" actions?
