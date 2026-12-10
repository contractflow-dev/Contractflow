# Contract groups: implementation plan

Contract groups replace subcontracts. A company puts the contracts it is a
party to into groups of its own choosing (a project, a site, a client) and
sees an overview of each group: its contracts, their status, and financial
totals, with amounts paid out and amounts received shown separately.

*Written 6 December 2026 against `feature/hse-inspections` at `187c939`.*

## Decisions

| # | Decision | Source |
| --- | --- | --- |
| 1 | Subcontracts are removed. Existing subcontracts become ordinary contracts. | Product owner |
| 2 | Amounts paid out and amounts received are shown separately. | Product owner |
| 3 | A contract sits in at most one group per company. | Product owner |
| 4 | A group belongs to one company and is private to it. Another party to the same contract never sees it, and may group the contract its own way. | Plan |
| 5 | Any company can use groups, not only contractors. Clients get the same overview. | Plan |
| 6 | Company Administrators create, rename and delete groups and move contracts between them. Every active member can list the groups. | Plan |
| 7 | A group's overview and contract table are for Company Administrators only (changed 7 December 2026). They cover every group contract the company is party to, through oversight, whether or not the admin holds a role on it. They are totals: the records behind them still need a workspace role to open. A member's group list counts only the contracts that member can see. | Product owner |
| 8 | Financial totals are per currency. Amounts in different currencies are never added together. | Plan, engineering rules "Money" |
| 9 | Each former main contract and its subcontracts are put into one group owned by the main contractor, so that link isn't lost. | Plan |

Decisions 4 to 9 are open to change before Stage 1 starts.

## What the overview shows

For one group, in each currency used by its contracts:

| Figure | Meaning |
| --- | --- |
| Contracts | Count by status (draft, active, completed, and so on). Archived contracts are left out. |
| Contract value | Sum of `current_value_minor`, split into contracts the company awards and contracts it is awarded. |
| Invoiced | Invoices in `BILLED_INVOICE_STATUSES`, split the same way. |
| **Paid out** | `received` payments on contracts where the company is the **awarding** party. |
| **Received** | `received` payments on contracts where the company is the **awarded** party. |
| Approved, not yet received | `approved` payments, per side. Payment on its way. |
| Outstanding | Invoiced minus paid, per side. |

Only a `received` payment counts as paid. This matches `EPaymentStatus` and
the invoice's `amount_paid_minor`.

Below the figures is a paginated table of the group's contracts: reference,
title, the company's side, status, value, and paid or received to date.

## Stages

There are three stages, each its own PR. The order follows the rule that
shared contracts change additively (engineering rules, "DTOs and shared
contracts"): add the new feature, move the web app off the old fields, then
remove the old fields.

### Stage 1: Contract groups

Adds groups alongside subcontracts. Nothing is removed.

*Built on `feature/hse-inspections`, 6 December 2026. The notes marked
"As built" record where the build differs from the first plan.*

**Database:** migration `ContractGroups`

- `contract_group`: `id`, `company_id`, `name`, `description`,
  `created_by_id`, timestamps. Unique on `(company_id, lower(name))`.
  Indexed on `company_id`.
- `contract_group_member`: `id`, `company_id`, `group_id`, `contract_id`,
  `added_by_id`, `created_at`.
  - Unique on `(company_id, contract_id)`: decision 3, enforced in the
    database.
  - Foreign key on `(group_id, company_id)` to the group, so a member row
    can't point to another company's group.
  - Indexed on `group_id` and `contract_id`.
- A trigger refuses a member row unless `company_id` is a `contract_party`
  of the contract.
- Deleting a group deletes its member rows. Contracts are untouched. Groups
  are not regulated records, so they are hard-deleted.
- `down` drops both tables. Spec under `apps/api/test/`.
- As built: migration `ContractGroups1794900000000` also indexes
  `invoice.issued_by_party_id`, which the group totals filter on and which
  had no index.

**API:** new module `apps/api/src/modules/contract-group/`

The module needs data owned by two other modules, so it reads that data
through those modules' exported services, not their repositories (engineering
rules §3; §9.2 and §9.3 list what not to copy):

- **Contract module** exports a new `ContractPortfolioService`, which
  returns, for a set of contract IDs, the contracts the caller can see:
  reference, title, status, value, currency, and the company's party and
  party type. It looks up the caller's membership itself.
  - As built: adding a contract to a group uses the already exported
    `ContractAccessService.authorizeContractOversight` for the visibility
    check, so the portfolio service only reads.
- **Financial module** exports a new `FinancialTotalsService`, which
  returns invoiced, approved, received and outstanding totals per contract
  party, direction (issued or billed) and currency, summed in SQL as
  `bigint`.
  - As built: it works from party IDs rather than contract IDs. An
    invoice's issuing and billed parties say which side the amount is on,
    so the financial module never reads contract tables.
- The financial module already imports `ContractModule`. Contract-group
  imports both of them, so there is no cycle.
- Contract-group's own persistence follows the port pattern:
  `contract-group-persistence.interface.ts`, a Unit of Work for writes, and
  a reader for reads.

Routes. Scope IDs travel in headers only (engineering rules, "Data access
and scope"):

| Method and path | Headers | Who | Does |
| --- | --- | --- | --- |
| `GET /contract-groups` | company | member | Paginated list, with each group's contract count. |
| `POST /contract-groups` | company | admin | Create a group. |
| `PATCH /contract-groups/:groupId` | company | admin | Rename, or change the description. |
| `DELETE /contract-groups/:groupId` | company | admin | Delete the group. Its contracts become ungrouped. |
| `GET /contract-groups/:groupId/overview` | company | member | The figures above. |
| `GET /contract-groups/:groupId/contracts` | company | member | Paginated contract table. |
| `PUT /contract/group` | company + contract | admin | Body `{ groupId }`. Put the contract in that group, moving it if it is already in another. |
| `DELETE /contract/group` | company + contract | admin | Remove the contract from its group. |

- Another company's group, or one that doesn't exist, answers the same 404.
- `PUT /contract/group` decides contract visibility first, through
  `authorizeContractOversight`, so a hidden contract answers 404, never 403.
- A duplicate group name answers 409.
- As built: instead of a new field on contract detail, `GET /contract/group`
  (company and contract headers, any reader who may see the contract)
  returns `{ group: { id, name } | null }`. The contract module would
  otherwise have to read the group tables or depend on the contract-group
  module, which depends on it.

**Web**

- New page `/dashboards/contract-groups`, laid out like the other table
  pages: the title above, and everything else inside one card. A create
  dialog for administrators.
- New page `/dashboards/contract-groups/[groupId]`:
  - figure tiles per currency, with paid out and received side by side;
  - the contract table, with Rename and Delete actions for administrators.
- On contract detail: the group's name, and a "Move to group" action for
  administrators.
- As built: no group filter on the contracts list. It would make the
  contract module read the group tables. The group page lists its own
  contracts instead. Revisit if the filter is wanted, through a port the
  contract-group module implements.
- RTK Query endpoints whose cache keys include the company. The cache reset
  on company switch already covers them.

**Tests**

- Migration spec (`up` and `down`).
- Integration specs:
  - Another company gets 404 for the group.
  - A member with no roles sees the group but none of its contracts or
    financial totals.
  - An administrator sees every contract in the group.
  - Putting a contract into a second group moves it.
  - Adding a contract the company isn't party to answers 404.
  - Totals are correct across two currencies and both sides.
- Unit tests for the totals, and web tests for both pages.

### Stage 2: Retire subcontracts

The API stops creating subcontracts and stops treating them differently. Old
fields stay in responses, with neutral values.

*Built 6 December 2026. "As built" notes record where the build differs.*

**Database:** migration `SubcontractsToGroups`

- For each main contract with subcontracts that aren't archived:
  - create a group owned by the main contractor (the awarded party on the
    main contract), named after the main contract's reference and title;
  - add the main contract and its subcontracts to it.
- Refuse, and report how many, if a backfilled contract is already in one
  of that company's groups. Stage 1 may have made such groups between the
  two deploys.
- `parent_contract_id` keeps its values in this stage, so `down` deletes
  only the groups this migration created. It records their IDs in a
  bookkeeping table, dropped in Stage 3.
- As built (`SubcontractsToGroups1795000000000`):
  - Archived subcontracts are grouped too, so the link survives a restore.
  - Each group is recorded as made by the main contractor's
    longest-serving active Company Administrator, else its longest-serving
    member.
  - It also refuses, and reports how many, if a main contract has no main
    contractor, a subcontract lacks the main contractor as a party, the main
    contractor has no members, or the group name is already taken.
  - It drops the `contract_party_rules` trigger, which kept the main
    contract's client off a subcontract. Without this, the database would
    still refuse what the API now allows. `down` restores it.

**API**

- `POST /contracts` with a non-null `parentContractId` answers 400 ("Subcontracts are no longer
  supported; use contract groups"). `null` is still accepted, so an older
  web app can still create contracts.
- Remove `requireSubcontractCreator`, `requireEligibleParent` and the
  subcontract-only invite rule. A former subcontract is managed like any
  contract: its awarding party (the old main contractor) acts as the client
  side. Stored roles are unchanged.
- Responses keep the old fields with neutral values:
  - `parentContractId` and `parentContract` are `null`;
  - `subcontracts` is `[]`;
  - `isSubcontract`, `canCreateSubcontract` and `invitesSubcontractors` are
    `false`;
  - `subcontractCount` is `0`.
- Role labels no longer switch to "Main Contractor" or "Subcontractor"
  wording.
- Activity rows of type `contract.subcontract_created` stay, and still
  display. They are history.
- Remove `subcontracts.integration.spec.ts` and the subcontract cases in
  the lifecycle, role-assignment, milestone and variation specs. Add a spec
  that a `parentContractId` is refused.
- As built, permission changes on a former subcontract:
  - Party invitations: sent, listed and revoked by the creating company's
    Company Administrator. Before, only the main contractor's Contractor
    Project Lead on the main contract could, and its administrators could
    not.
  - Inviting the main contract's client onto it is allowed.
  - Status changes, roles and workspaces were already decided by the
    contract's own parties, so they are unchanged.
- As built: `contract.subcontract_created` stays in
  `CONTRACT_ACTIVITY_ACTIONS` so older entries can still be filtered; the
  API no longer writes it.

**Web**

- Remove the parent contract picker from the create wizard and from editing.
- Remove `SubcontractsSection`, `ParentContractLine` and `SubcontractNote`
  (in `related-contracts.tsx`), and the `isSubcontract` label switch.
- Update the tests that cover them.
- As built: everything a user could see or do with subcontracts is gone:
  the parent picker, the `?parent=` new-subcontract page, the Subcontracts
  card, the "Subcontract of …" lines and the archive warning.
  - Moved to stage 3: the code that switches wording on `isSubcontract`,
    `parentContractId` or `invitesSubcontractors` (role and side names,
    "Invite Subcontractor"). The API now always sends false or null, so it
    already shows main-contract wording. Stage 3 removes those fields, and
    the compiler then lists every remaining use.

**Not removed:** the `SUBCONTRACTOR` party classification. It describes what
kind of company a party is, not a contract hierarchy, so it stays.

### Stage 3: Remove the leftovers

Merge this only after Stage 2's web app is deployed everywhere.

*Built 7 December 2026. "As built" notes record where the build differs.*

- Migration `DropParentContract`:
  - drops the `contract_parent_rules` trigger and function,
    `ck_contract_not_own_parent`, the foreign key, the index and
    `parent_contract_id`;
  - drops Stage 2's bookkeeping table.
  - Its `down` can recreate the column but not its values. The PR states the
    roll-forward plan: groups now carry the relationship.
- Remove from `contracts-schema`:
  - the fields `parentContractId`, `parentContract`, `subcontracts`,
    `isSubcontract`, `canCreateSubcontract`, `invitesSubcontractors` and
    `subcontractCount`;
  - `contractRoleLabel`'s subcontract branch;
  - `ContractRelationSummary`, if nothing else uses it.
- Remove the entity's `parentContract` relation. (`findVisibleSubcontracts`
  went in stage 2.)
- Web: remove the wording switches deferred from stage 2, including
  `contract-role-labels.tsx`'s subcontract context, `financeSides`,
  `incidentSides` and the Project role names.
- Update the ERDs in `packages/db/docs/`.
- As built (`DropParentContract1795300000000`):
  - `down` restores the column and every rule on it (foreign key, CHECK,
    index, trigger) and an empty bookkeeping table, so the earlier
    migrations can still be reverted. The parent links are not restored.
  - `contract.subcontract_created` stays in the activity actions, and the
    web still names it, for older entries.
  - The request DTO no longer has `parentContractId`. The API's global
    whitelist strips unknown fields, so a stale client that still sends one
    gets an ordinary contract, not an error.
  - Web: the role and side wording helpers are now constants
    (`FINANCE_SIDES`, `INCIDENT_SIDES`, `PROJECT_ROLE_NAMES`), and
    `contract-role-labels.tsx` is deleted.
  - The ERDs show contract groups and no parent column.
    `ContractFlow_Current_State_ERD.mmd` was already behind the migrations
    before this work; its header now says which later migrations it doesn't
    show.

## Adding many contracts at once

*Built 7 December 2026, after stage 2.*

Company Administrators add several contracts to a group together, in two
places:

- **Contract register:** tick contracts, then "Add to group". The archived
  view has no ticks. The selection belongs to the page on screen: another
  page, search, filter or sort clears it.
- **A group's page:** "Add Contracts" opens a picker with search and
  pages. Contracts already in the group show ticked and locked (checked
  against the group's first 100; adding one of the rest again changes
  nothing). Choices are kept across pages.

Both hand the contracts to one dialog, which:

- sends one `PUT /contract/group` per contract, four at a time. No bulk
  endpoint, so contract IDs stay in the `X-Contract-Id` header as the
  engineering rules require, and the API checks every contract on its own;
- warns that a contract already in another of the company's groups moves;
- refreshes the group data once, after the whole batch;
- lists any contract that couldn't be added, with the API's reason. The
  others stay added: there is no all-or-nothing.

The shared `DataTable` takes an optional `selection`: a checkbox per row
and card, one for the page (partly ticked when some are), and rows that
can be shown ticked but locked.

## Risks

- **Financial data read across modules.** The totals must come from the financial
  module's exported service. Reading `payment` or `invoice` from the
  contract-group module would add a §9.3 violation.
- **Visibility in totals.** Totals are computed only over the contract IDs
  that `ContractPortfolioService` returns for the caller. A test proves a
  member without roles gets zero.
- **Backfill on deploy.** Stage 2's migration runs unattended on Render. It
  checks the data before writing and refuses if it finds a conflict.
- **Former subcontracts in use.** Who may manage a former subcontract's
  lifecycle and invite parties moves to the ordinary rules. Stage 2's PR
  lists the permission differences, so the change is deliberate.
