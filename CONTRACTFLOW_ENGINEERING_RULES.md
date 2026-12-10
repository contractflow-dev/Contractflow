# ContractFlow Engineering Rules

These rules describe how to extend the current ContractFlow codebase.
Inspect existing code before changing it, and follow the closest
established pattern rather than creating a parallel architecture to
match an illustration in this document.

### Precedence

When this document and existing code point in different directions,
decide in this order:

1.  **The rules in this document.** They describe what new and changed
    code must do.
2.  **Existing code that complies with these rules.** Within those
    limits it shows how things are done here: layout, naming, helpers,
    test style.
3.  **Other existing code.** It records how the system currently works
    and must be understood before it is changed, but it is never a
    template.

Code listed in section 9 (Known violations) falls under item 3. Do not
copy it, even when it is the closest example of what you are building.
If a rule here contradicts how the code works rather than how it should
be written (for example, a guard behaves differently from its
description), the code is right about behavior: report the discrepancy
and fix this document.

## 1. Core principles

-   Keep changes focused and preserve existing behavior unless a change
    is required.
-   Give each module and file a clear responsibility.
-   Reuse existing contracts, components, services, repositories,
    utilities, and validation before adding new ones. Within a module,
    reuse its own repositories and helpers directly. Across modules,
    "reuse" means calling the owning module's exported service or port,
    never its repository (see Module boundaries).
-   Use explicit TypeScript types and avoid `any`.
-   Preserve the established naming, formatting, and testing conventions
    in the affected area.
-   Do not move or reorganize unrelated code to make the repository look
    more uniform.

## 2. Workspace structure

ContractFlow is a pnpm workspace. Its current application and package
layout is:

``` text
apps/
  api/
    src/
      common/
      config/
      modules/
        admin/
        compliance/
        contract/
        cross-cutting/
        delivery/
        financial/
        hse/
        identity/
        mail/
        site-operations/
  web/
    src/
      app/
      components/
      features/
      hooks/
      lib/
      services/
      store/
packages/
  contracts-schema/
  db/
  ui/
infra/
```

Do not assume that packages such as `packages/shared` or
`packages/contracts` exist. Shared API and domain types belong in
`packages/contracts-schema`; reusable UI primitives belong in
`packages/ui`. `packages/db/docs` holds the entity relationship diagram
and user stories; it is documentation, not a workspace package. Add a
new workspace package only when code must be shared by two or more apps
or packages and fits none of the existing packages, with the
maintainer's approval. Wire it into the workspace and its consumers in
the same change.

## 3. Backend architecture

The API is a NestJS application. Its feature modules do not all use
identical internal layouts: some files are directly under a module,
while others are organized into folders such as `controllers/`,
`services/`, `repositories/`, `entities/`, `dto/`, and `interfaces/`.

When extending a module:

-   Inspect that module and a closely related module first.
-   Keep files in the module's existing layout. For a new module, use
    the clearest applicable existing pattern; do not add duplicate
    root-level and nested implementations of the same responsibility.
-   Register controllers, providers, imports, and exports in the module
    definition. Export only what other modules need, and only
    application services, ports, and guards: never repositories, entities,
    or context factories. Existing repository exports are listed in
    section 9.2.
-   Module dependencies must not be circular, and `forwardRef()` must not
    be used to get around one (see Module boundaries).

### Responsibilities

-   **Controllers** handle HTTP routing, request context,
    guards/decorators, request DTOs, and response status or cookies.
    They delegate business operations and do not implement business
    workflows.
-   **Services** implement business rules and coordinate operations.
    Keep unrelated responsibilities separate.
-   **Repositories** (and the context factories that build them for a
    Unit of Work) hold every database query and write. Every module that
    persists data has them; there is no module whose services query the
    database themselves. Keep query details out of controllers and
    services.
-   **Entities** describe persistence and relationships; they do not
    implement HTTP or presentation behavior.

Keep persistence implementation details in repository and database
infrastructure files. The API architecture test
(`apps/api/src/common/architecture/application-service-boundaries.spec.ts`,
run with `test:architecture`) checks exactly three things:

1.  No file under a module's `services/` folder imports TypeORM, injects
    persistence through `@nestjs/typeorm`, uses a TypeORM type
    (`DataSource`, `EntityManager`, `QueryRunner`, `Repository`,
    `SelectQueryBuilder`), or calls a database operation (`query`,
    `getRepository`, `createQueryBuilder`, `transaction`, and similar).
2.  Persistence and transaction-context interface files contain no
    TypeORM objects.
3.  Listed module pairs never import in the forbidden direction. Today
    the only pair is identity → contract: identity never imports from
    the contract module.

Everything else in this document, including injecting concrete
repositories into services, cross-module repository access, exported
repositories, scope handling, and the rules in section 9, is checked
**only in code review**. A passing architecture test is not evidence of
compliance with those rules. When tooling starts enforcing one of them,
add it to this list in the same change.

The project has a shared generic repository at
`apps/api/src/common/database/repositories/base.repository.ts`. It
accepts an optional scope type and provides scope hooks and scoped CRUD
operations. Every method takes the scope as its first argument, and
scope conditions are merged last so callers cannot override them. Scoped
subclasses live beside it:

-   `CompanyScopedRepository` filters and stamps `companyId`, and throws
    when the company context is missing. Use it for company-owned rows
    such as `CompanyUser`, `CompanyInvitation`, and `Document`.
-   `ContractScopedRepository` filters on `contractId`. When the scope
    includes a `companyId`, it also verifies that the company is a
    `ContractParty` of the contract. Use it for contract-owned rows such
    as delivery, financial, HSE, compliance, and site-operations
    records.
-   `AppendOnlyContractScopedRepository` is for contract-scoped
    histories that must not be updated or deleted, such as contract
    status history and inventory transactions.

Choose the base from the entity's actual ownership columns and
relationships. `ContractRepository` extends `BaseRepository` directly
and overrides its scope hooks with `IContractVisibilityScope`. A
contract is visible to a reader only when the reader's company is a
party to it **and** the reader either holds an active role assignment
on that party or, where the caller allows oversight, is an active
Company Administrator of that company. Company membership alone never
makes a contract visible, so a new contract query must apply this
scope, not just a party check. Its generic find and write methods are
disabled for that reason. Unscoped repositories (for example users,
sessions, and companies) may be used only by code that has already
established, in the same request, who the caller is and what they may
reach: the session guard for the caller's own records,
`CompanyContextGuard` or `CompanyScopeService` for company data, or
`ContractAccessService` for contract data. The deliberate exceptions
are lookups by a secret token (an invitation or verification link),
where the token is the authorization.

Application services must not import or inject TypeORM objects or
perform database queries. They must depend on application-level
persistence ports, never on concrete repository classes; TypeORM
repositories and transaction-context factories implement those ports in
the infrastructure layer. Not all services meet this yet: section 9.1
lists the ones that inject repositories directly. Keep ports focused on the
operations a service needs, and do not add repository layers that merely
duplicate existing abstractions.

A **port** in this codebase means:

-   **File:** `<feature>-persistence.interface.ts` in the module's
    existing interface folder. Some modules use `interface/` and some
    `interfaces/`; use the one the module already has, and `interfaces/`
    for a new module.
-   **Writes:** an `I<Feature>Context` interface listing the operations
    a transaction may perform, an `I<Feature>UnitOfWork` type
    (`IUnitOfWork<I<Feature>Context>`), and a `<FEATURE>_UNIT_OF_WORK`
    injection token (`Symbol`).
-   **Reads outside a transaction:** an `I<Feature>Reader` interface and
    a `<FEATURE>_READER` token.
-   **Implementation:** a context factory and repositories in the
    module's `repositories/` folder, bound to the tokens in the module
    definition.
-   **Canonical example:** `hse/interface/incident-persistence.interface.ts`
    with `hse/repositories/incident-context.factory.ts`. Copy its shape,
    but not its cross-module repository access (section 9.2).

"Application-level contract" and "explicitly defined port" elsewhere in
this document mean either such a port or an exported application
service method.

### Code organisation and responsibility boundaries

-   Keep feature-specific constants, configuration keys, and domain
    helpers with the feature that owns them. Use the module's
    established `constants/`, `config/`, or equivalent location when one
    exists; do not create a new folder solely to satisfy a naming
    preference.
-   Distinguish fixed domain/application constants from
    deployment-specific configuration. Keep values that may differ by
    environment or operator choice in the existing configuration system
    (for example, `ConfigService` and validated environment variables).
    Do not hardcode secrets or environment-specific values.
-   Extract a helper when at least one of these is true: it is used in
    two or more places; it encodes a business rule that deserves its own
    unit test; or naming it explains logic a reader would otherwise have
    to work out. Otherwise keep the code where it is. Do not extract
    every local expression, one-off operation, or short sequence into a
    separate function or file.
-   A helper that needs no dependency injection, lifecycle hook, or
    framework service is a plain exported function (a `*.rules.ts` file
    is the usual home, for example `hse/services/inspection.rules.ts`),
    not an injectable provider.
-   Keep application services focused on coordinating business
    operations. Move persistence queries to repositories, HTTP concerns
    to controllers, configuration access to the established
    configuration boundary, and reusable domain calculations to focused
    helpers or domain services where that separation makes the code
    clearer.
-   Do not create abstractions pre-emptively. Introduce a new class,
    provider, interface, or package only when the code needs it today:
    a second implementation exists, a module or infrastructure boundary
    requires it (a port, an exported service), or the rules in this
    document call for it. "We might need it later" is not a reason.

### Module boundaries and dependency management

-   A feature module owns its business rules and the persistence
    operations required to implement them. Other modules must not reach
    into its internal repositories, queries, or infrastructure
    implementations.
-   Entities are the exception for relations only. An entity may name
    another module's entity as a TypeORM relation target (for example
    `@ManyToOne(() => Contract)`), because the database relationship is
    real. A module must not use that relation, or the other module's
    entity class, to query, create, update, or delete the other
    module's rows: no `getRepository(OtherEntity)`, no query builder or
    join that reads the other module's table to make a decision, and no
    eager loading of the other module's data in place of asking it.
    The shared scope enforcement in `common/database/repositories`
    (for example `ContractScopedRepository` checking `ContractParty`) is
    infrastructure every module relies on and is not a violation.
-   When one module needs another module's capability, use the owning
    module's exported application service or an explicitly defined
    application-level port. Export only the capability consumers need;
    keep implementation details private.
-   Do not solve cross-module access by importing another module's
    concrete repository into a service or transaction/context factory.
    If a required operation is missing, add it at the owning module's
    supported boundary.
-   Avoid duplicating another module's business rules or querying its
    tables directly. Ask the owning module to perform or expose the
    operation so its authorization, invariants, and persistence rules
    remain centralized.
-   Keep dependencies directed toward stable application contracts. Do
    not introduce circular module dependencies; do not use
    `forwardRef()` to hide an unclear ownership or dependency problem.
-   Transaction coordination must respect module ownership. A
    transaction context or Unit of Work must not become a shortcut for
    accessing another module's private repositories; expose the
    necessary operation through an intentional application-level
    contract.
-   When another module's write must share a transaction (for example
    an audit entry that has to succeed or fail with the change it
    records), the owning module exports a transaction-context factory
    for just that operation (an `ITransactionContextFactory<IPort>`
    behind an injection token), and the consuming module's context
    factory adds what it returns. The owning module keeps its table and
    its write rules. Example: `COMPANY_AUDIT_LOG_WRITER_FACTORY` from
    `identity`, used by `contract-group` to record group changes in
    `company_audit_log`.

### Data access and scope

-   Enforce authorization in the backend; frontend-supplied company or
    contract IDs are not proof of access.
-   Scope identifiers (`companyId`, `contractId`, and any future
    identifier that selects which tenant or contract a request acts on)
    travel **only in request headers**. They never appear in a URL
    path, a query string, or a request body:
    -   Do not add them to route paths, query DTOs, or body DTOs, and
        never read them with `@Param()`, `@Query()`, or `@Body()`.
    -   One check point (the guards) then decides scope for every route.
        The IDs don't leak through URLs or logs, and no DTO can carry a
        scope different from the one that was authorized.
-   **Company scope.** Company-scoped routes use `CompanyContextGuard`.
    It requires an `X-Company-Id` header containing a ULID, rejects
    *any* `companyId` query or route parameter with 400, and verifies
    active membership in an active company. Controllers read the value
    with `@CurrentCompanyId()`.
-   **Contract scope.** Single-contract routes add `ContractContextGuard`
    after `CompanyContextGuard`. It requires an `X-Contract-Id` header
    containing a ULID and rejects any `contractId` query or route
    parameter with 400. Controllers read the value with
    `@CurrentContractId()`. The guard only establishes *which* contract
    is addressed; access is decided by `ContractAccessService`.
-   **Route naming follows from this.** A plural path is a collection
    inside the header company (`/contracts`). A singular path is the one
    record the headers name (`/company/members`, `/contract/parties`,
    `/contract/hse/incidents`). IDs of child records owned by that scope
    (`:siteId`, `:invitationId`, `:incidentId`) stay in the path.
-   **Query parameters** carry only pagination, sorting, search, and
    filters that narrow results inside the authorized scope. A filter
    never widens or replaces the scope.
-   **A new scope header** must also be added to `allowedHeaders` in
    `apps/api/src/configure-app.ts`, or browsers block it at the CORS
    preflight.
-   **Workspaces and protected contract resources** go through
    `ContractAccessService.authorize`. It checks company membership, the
    company's party, the contract workspace, and the user's role
    assignment for that workspace, then returns the contract scope to
    use. Company Administrator rights alone never open a workspace.
-   **General contract information** (detail, parties, status history)
    may use `ContractAccessService.authorizeContractOversight`. It also
    admits a Company Administrator of a party company who holds no role,
    read-only. Never use its result to open a workspace or a protected
    contract resource.
-   **The same 404 for unseen and missing.** When the reader cannot see
    the contract, every access method answers 404 "Contract was not
    found", exactly as for a contract that doesn't exist. Use 403 only
    once the contract is visible: for a workspace the reader's roles
    don't open, or an action their role doesn't allow. Contract
    management operations (lifecycle, sites, signatory, party
    invitations, role management) decide visibility *before* their own
    permission checks, so a 403 never confirms a hidden contract exists.
-   Every company- or contract-scoped read and write must enforce the
    relevant scope. Use the existing repository scope hooks or explicit
    scoped methods.
-   A contract may be visible through its company-party relationship
    rather than a direct `companyId` column. Inspect the entity and
    existing authorization flow instead of assuming every contract has
    direct company ownership.
-   Do not bypass scoping through a generic lookup, update, delete, or
    join.
-   Use a transaction for multi-record operations that must succeed or
    fail as a unit. Application services coordinate those operations
    through the existing Unit of Work and transaction context. The
    infrastructure creates all transaction-bound repositories from the
    same transaction; never expose its `EntityManager`, `DataSource`, or
    `QueryRunner` to a service.

### Side effects, concurrency, and errors

-   **Side effects run after commit.** Emails, notifications, webhooks,
    and calls to other systems never run inside a transaction that can
    still roll back, or the recipient gets a link to a record that was
    never saved. Return what the side effect needs from the Unit of
    Work and send it afterwards. If sending fails, make the committed
    record unusable (for example, expire the invitation) and report the
    failure; `common/application/send-after-commit.ts` does this.
-   **Keep transactions short.** No network calls, file storage
    requests, or slow work inside a transaction.
-   **Allocate numbers under a lock.** A per-contract sequence or
    reference number (`INC-001`, `INS-001`, invoice and payment
    numbers) is read and incremented only after taking an update lock on
    the contract row (or the parent row the sequence belongs to) in the
    same transaction. Back it with a unique constraint.
-   **Make money-moving creates idempotent.** An operation that records
    or moves money accepts an idempotency key, stored with a unique
    constraint, so a retried request returns the first result instead
    of creating a second record. Payments follow this pattern.
-   **Errors don't leak internals.** Responses never contain SQL,
    constraint or table names, stack traces, row values, or the IDs of
    records the caller can't see. Database rule violations reach the
    client through the global `DatabaseErrorFilter`
    (`common/filters/database-error.filter.ts`) as 400 or 409 with a
    fixed message. A service that can say something more specific
    ("this email is already in use") catches the error itself first.
-   **Use 404 for anything the caller may not see.** Answering 403 or a
    differently worded 404 confirms that the record exists. See "The
    same 404 for unseen and missing" above.

### Entities and schema changes

-   Keep entities in their feature's existing `entities/` directory and
    follow the entity's actual database model.
-   Do not assume that every entity extends one shared `BaseEntity`. The
    repository includes `BaseCustomEntity` and other entity patterns;
    reuse a base only where the feature already calls for it.
-   Use migrations for schema changes. Do not enable TypeORM schema
    synchronization as a substitute for migrations; it is hard-coded off
    (`common/database/typeorm-execution-options.ts`) and a test keeps it
    off.
-   Define relationships and constraints only when they represent real
    domain requirements. Use an explicit junction entity when a
    relationship has its own attributes or lifecycle.

#### Migration safety

Render runs `migration:run` automatically at every deploy
(`render.yaml`), so a migration runs unattended against production data
the moment it merges. Every migration must therefore be safe to run that
way:

-   **Register it.** Add the class to `registered-migrations.ts` and its
    name to `migration-order.spec.ts`. Unregistered migrations never
    run.
-   **Refuse rather than damage.** When `up` would lose, rewrite, or
    misread existing rows (making a column required, changing a
    meaning, tightening a constraint), it must first check the data and
    throw with a clear message if the change isn't safe, so the deploy
    fails instead of corrupting data. Backfill only where the correct
    value is certain.
-   **Reverse it.** Every migration has a working `down`. Where a true
    reversal is impossible, `down` refuses with a message and the PR
    states the roll-forward plan.
-   **Test it.** Give each migration that changes or protects data a
    spec under `apps/api/test/` that runs `up` and `down` on a
    disposable PostgreSQL database. Never point migration or
    integration tests at a database that holds real data. The test
    helpers refuse anything that doesn't look disposable; don't weaken
    that check.
-   **Index what you filter on.** Index every scope column
    (`contract_id`, `company_id`) and every foreign key used in joins or
    lookups, in the same migration that adds the column. Add composite
    indexes for common scope-plus-filter queries, for example
    `(contract_id, status)`.
-   **Protect settled records in the database.** Records that must not
    change once finished (an approved variation, a certified invoice, a
    completed inspection, history rows) get a trigger that rejects the
    change. A rule enforced only in a service can be bypassed by the
    next query that forgets it.
-   **Don't run it yourself against a persistent database.** Running
    migrations against a shared, staging, or production database, or a
    developer database holding data, needs explicit approval from the
    person responsible for it. Local disposable databases are fine.

### Data conventions

-   **Identifiers** are ULIDs. Entities extending `BaseCustomEntity` get
    one on insert; don't generate IDs another way.
-   **Money** is never a floating-point number, and follows the shared
    contract in `packages/contracts-schema/src/common/money/minor-amount.ts`:
    -   Store it as a `bigint` column of minor units (named `*_minor`)
        beside an explicit currency code.
    -   In the API, every monetary `*Minor` field is a `MinorAmount`, a
        decimal integer string (`"250000000"` is NGN 2,500,000.00), in
        requests and responses. Never send money as a JSON number.
    -   Validate incoming amounts with `validateMinorAmount`, calculate
        with `BigInt` (`minorAmountToBigInt`), and turn results back
        into strings with `toMinorAmount`.
    -   Total money in SQL with `sumBigint`
        (`apps/api/src/common/database/utils/sum-bigint.ts`), which
        returns a `bigint`. Never convert a money value to `Number`.
    -   Rates (`*Bps`), exchange rates (`*Micro`), and quantities
        (`*Milli`) are not money and keep their own integer formats.
-   **Timestamps** (moments) are `timestamptz` and stored in UTC.
    Convert to local time only for display.
-   **Calendar dates** with no time of day (due dates, payment dates,
    contract start and end) are `date` columns. Work out "today" for a
    contract in the contract's own time zone, not the server's.
-   **Lists** are paginated with the shared `page` and `limit` query DTO
    (`common/dto/pagination-query.dto.ts`), capped at `MAX_PAGE_LIMIT`
    (100). Never return an unbounded list.
-   **Deletion.** Follow each entity's existing soft- or hard-delete
    behavior, and state the policy for a new entity in its PR.
    Regulated records (financial, HSE, compliance, contract status and
    history) are never hard-deleted once they are submitted, issued,
    completed, or otherwise relied on by the other party. Removing a
    draft or a work-in-progress item (a draft invoice, a finding on an
    inspection still in progress) is allowed.

### DTOs and shared contracts

-   Validate incoming API data with the validation approach already used
    by the module.
-   Keep API-specific request and response DTOs in the module's
    established DTO layout. The repository uses both flat DTO
    directories and nested request/response directories; do not
    reorganize an existing module solely to enforce one layout.
-   Put types that are part of the API contract shared by the API and
    web app in `packages/contracts-schema`. Keep TypeORM entities,
    NestJS providers, and framework-specific validation decorators out
    of that package.
-   Export shared package APIs through its existing domain and package
    entry points. Prefer package exports over cross-package deep
    imports.
-   **Change shared contracts additively.** Removing or renaming a field
    in `contracts-schema` or a public endpoint, or changing its type or
    meaning, is a breaking change. Add the new shape first, move the web
    app to it, and remove the old shape only once nothing uses it. The
    API and web app may deploy at different moments, so for a while each
    must work with the other's previous version.
-   Responses are built by a response DTO or mapper that lists each
    field explicitly; never return an entity. They never contain
    password hashes, raw tokens, internal secrets, or fields the caller's
    role may not see.

### Authentication and authorization

-   Keep authentication (establishing identity) distinct from
    authorization (deciding access).
-   Protect routes with the existing guards and use explicit
    public-route metadata only for intentionally unauthenticated
    endpoints.
-   Verify active membership and the required company or contract role
    before granting scoped access, using the existing mechanisms rather
    than a new check:
    -   **Signed in:** the global `SessionAuthGuard` (opt out only with
        `@Public()`).
    -   **Company member:** `CompanyContextGuard`, or `CompanyScopeService`
        inside a service.
    -   **Company Administrator:** the owning service's admin check,
        such as `CompanyService.getAdminOverview` or
        `ContractAccessService.authorizeCompanyOversight`.
    -   **Contract reader or role:** `ContractAccessService.authorize`,
        or `authorizeContractOversight` for general contract information.
    -   **Platform administrator:** `PlatformAdminGuard`.
-   Keep platform-administrator privileges distinct from company roles.
-   Preserve the existing session and cookie behavior when changing
    identity flows.

### Security and operations baseline

-   **Rate-limit public endpoints that take a secret.** Sign-in, account
    tokens, and invitation or verification links use `@RateLimited()`
    from `common/throttling/rate-limits.ts`. Sign-in also uses
    `@LimitPerEmail()`. A new public route that accepts a token,
    password, or code must be rate-limited in the same change.
-   **Client addresses behind a proxy.** Rate limits and session records
    read the client IP through Express's `trust proxy`, set from
    `TRUST_PROXY_HOPS`. Set it to the number of proxies in front of the
    API (1 on Render). Never trust `X-Forwarded-For` beyond that count.
-   **Database TLS verifies the server.** With `DB_SSL` on, the
    database certificate is checked. Supply `DB_SSL_CA` for a provider
    with its own CA. `DB_SSL_ALLOW_UNVERIFIED` exists only as a
    last-resort switch and logs a warning; don't make it the default.
-   **Secrets and configuration** come from validated environment
    variables (`apps/api/src/config/env.validation.ts`) read through
    `ConfigService`. Never commit secrets or `.env` files, and add every
    new variable to the validation and to `.env.example`.
-   **Uploads** are checked after upload against the size, declared
    type, checksum, and leading bytes the document service records,
    never trusted by file extension or client-declared type alone.
-   **Logs** never contain passwords, tokens, cookies, session IDs,
    invitation links, or personal data beyond IDs. Log the ID of the
    record or user, not its contents.
-   **New dependencies** need a stated reason and approval, are pinned
    to an exact version, and should be published for at least two weeks.
    Prefer the official package for the framework.
-   **Shutdown.** The app closes on SIGTERM after in-flight requests
    finish. A provider that holds a connection or client releases it in
    `onApplicationShutdown`, not `onModuleDestroy`, which runs while
    requests are still being served.

## 4. Frontend architecture

The web app uses Next.js App Router with feature-oriented code. Its
current layout includes:

``` text
apps/web/src/
  app/          # Routes and layouts
  components/   # Shared application components
  features/     # Feature-specific UI and state
  hooks/
  lib/
  services/     # API clients and feature API operations
  store/        # Redux store setup and shared hooks
```

-   Keep routes and layouts in `src/app`.
-   Put feature-specific screens, components, state, and hooks in the
    existing feature directory. Current feature names include `auth`,
    `companies`, `company-dashboard`, `contracts`, `admin`,
    `onboarding`, `invitations`, `ui`, and `workspace`.
-   Put genuinely reusable application UI in `src/components` or the
    shared `packages/ui` package, following existing usage.
-   Follow the established `services/`, Redux Toolkit, and feature-state
    patterns. Do not introduce a second API or state-management
    architecture. RTK Query endpoints are added with
    `api.injectEndpoints()` in a `src/services/*Api.ts` file; import
    them through the `@/services/...` alias.
-   **Scope in requests.** Never put `companyId`, `contractId`, or other
    scope IDs in an API URL, RTK Query `params`, or a request body.
    Build scoped requests with the helpers in `src/services/api.ts` and
    spread the result into the endpoint's `query`:
    -   `companyRoute(companyId, path)` for `/company/...` routes;
    -   `companyCollectionRoute(companyId, path)` for company-scoped
        collections such as `/contracts`;
    -   `contractRoute(companyId, contractId, path)` for
        `/contract/...` routes.
-   **Scope in the cache key.** RTK Query caches by endpoint
    *arguments*, not by headers. Scoped endpoints must therefore take
    `companyId` (and `contractId` where relevant) as arguments and pass
    them to the helpers above, so a response cached for one company is
    never served under another. Do not rely on the base query to supply
    the scope header.
-   The base query fills `X-Company-Id` from
    `workspace.activeWorkspaceId` **only as a fallback** for an endpoint
    that didn't set it. As a second line of defence, the store clears
    the API cache whenever the user switches from one company to
    another (`src/store/companySwitch.ts`); keep that in place.
-   Endpoints that must not carry company context (authentication,
    public invitation links, company listing, access summary and
    creation, platform administration) are listed in
    `COMPANY_CONTEXT_EXEMPT_ENDPOINTS`; add new endpoints of that kind
    there.
-   Take every request and response type the web app exchanges with
    the API from `@contractflow/contracts-schema`; don't redeclare them
    locally. Do not import backend entities or repositories into the
    web app.
-   Preserve existing accessibility, responsive behavior, and
    user-facing workflows when changing UI.
-   **Every screen that loads data handles loading, empty, and error
    states.** An error shows the message and a Retry, never an empty
    list. `DataTable` (`src/components/data-table/data-table.tsx`) does
    this for tables through its `isLoading`, `error`, `onRetry`, and
    `empty` props; use it rather than a hand-built table. Distinguish
    "nothing yet" from "nothing matches the filters".
-   **Every mutation reports failure.** Show the API's message with
    `getApiErrorMessage` and `notifyError`, or inline in the form. A
    failed save must never look like a successful one.
-   **List pages** keep only the page title above the content. The
    description, primary action, search, filters, toolbar, and table
    sit inside one card (`ListCard`).
-   **At most two inputs per row**, at every screen width: in forms,
    dialogs, and wizards, in search, filter, and sort controls above
    tables, and in table rows. Use one column on narrow screens and at
    most two (for example `sm:grid-cols-2`) on wider ones, never
    `grid-cols-3` or more for inputs. Checkboxes, switches, and buttons
    beside a field don't count. Wide rows of inputs hurt scanning,
    error display, and narrow layouts.

## 5. Naming and imports

-   Follow the naming and file casing already used in the affected
    module. Existing code includes both kebab-case backend files and
    established camelCase/PascalCase frontend files.
-   Use descriptive PascalCase class names and camelCase variables and
    methods.
-   Follow existing enum naming in the relevant domain; shared enums
    commonly use the `E` prefix.
-   Do not impose an `I` prefix on every interface. Match the convention
    of the containing module and shared package.
-   Use `import type` for type-only imports when consistent with the
    surrounding code.
-   Avoid circular imports, duplicate imports, and unnecessary barrel
    exports. Follow configured lint and formatting rules for import
    ordering.

## 6. Testing and validation

Add or update tests for every behavior change: anything that changes
what an endpoint, screen, rule, or migration accepts, returns, allows,
or stores. Pure renames, formatting, and comments need none.

-   API unit and integration tests use the API's Vitest setup.
-   Web tests use the web app's Vitest setup.
-   Cover authorization and company/contract scope boundaries for
    protected data access. Every new or changed scoped endpoint is
    tested against the cases below that apply to it, with the status
    the current guards and `ContractAccessService` produce:

    | Case | Expected |
    | --- | --- |
    | No session | 401 |
    | `X-Company-Id` or `X-Contract-Id` missing or not a ULID | 400 |
    | `companyId` or `contractId` in the query string or path | 400 |
    | Signed in, but not an active member of the header company | 403 |
    | Member, but the company is not a party to the contract | 404 "Contract was not found" |
    | Party member with no role on the contract | 404 "Contract was not found" |
    | Contract does not exist | 404, the same body as the two rows above |
    | Company Administrator with no role, general contract information | 200, read-only |
    | Company Administrator with no role, a workspace route | 403 |
    | A role that doesn't open this workspace, or this action | 403 |
    | The right role | 2xx |

    `contract-visibility.integration.spec.ts` and
    `contract-workspace-access.integration.spec.ts` in
    `apps/api/test/integration/contract/` show how these cases are set
    up.
-   A repository that adds a scoped query gets an integration test
    proving that rows from another company or contract are never
    returned or changed.
-   Test observable behavior and failure cases, not only implementation
    details.

Start with the smallest relevant command, then widen. Before a change is
reported as done, these must have run and passed for each app it
touches: the affected specs, the type check, and lint; for the API also
`test:architecture`, and `test:integration` against a disposable
database when queries, migrations, or scope handling changed. The
commands:

-   API: `pnpm --filter @contractflow/api test -- <test-selector>`
-   API service boundaries:
    `pnpm --filter @contractflow/api test:architecture`
-   API integration: `pnpm --filter @contractflow/api test:integration`
    (requires a PostgreSQL test database)
-   API type check: `pnpm --filter @contractflow/api typecheck`. It
    checks application code (`tsconfig.build.json`) and tests, including
    `test/`, with the Vitest types (`tsconfig.test.json`). The build is
    not a type check for tests: `tsconfig.build.json` excludes every
    `*spec.ts` file, so a broken test still builds. Do not use
    `tsc -p tsconfig.json`; it compiles tests without the Vitest types
    and reports errors that don't apply.
-   API lint/build: `pnpm --filter @contractflow/api lint` (oxlint) and
    `pnpm --filter @contractflow/api build`
-   Web: `pnpm --filter @contractflow/web test -- <test-selector>`
-   Web type check: the web app has no `typecheck` script; run
    `npx tsc --noEmit -p tsconfig.json` from `apps/web`.
-   Web lint/build: `pnpm --filter @contractflow/web lint` and
    `pnpm --filter @contractflow/web build`
-   Workspace build: `pnpm build`

Report commands that could not be run and failures accurately; do not
describe unverified behavior as passing.

## 7. AI-assisted implementation checklist

Before changing code:

1.  Inspect the relevant feature, tests, module registration, and shared
    contracts.
2.  Trace the existing user and data-access flow, including
    authorization and transaction boundaries.
3.  Identify reusable code and the closest established pattern that
    complies with these rules (see Precedence). Check section 9 before
    using a file as an example.

After changing code:

1.  Check imports, types, module registration, and exports.

2.  Verify scope enforcement and error behavior.

3.  Run focused tests, the type check, and the relevant lint/build
    checks (commands in section 6).

4.  Report modified files, validation results, and any intentional
    deviations in the completion report (the PR description, or the
    final message when there is no PR). List each command run with its
    result, and each check that could not run with the reason.

5.  Leave unrelated worktree changes untouched.

6.  Perform an architectural self-review before declaring the work
    complete, and answer each question below in one line in the
    completion report ("yes", or what doesn't and why):

    -   **Single Responsibility:** does each changed class, function,
        and file have one clear reason to change?
    -   **Separation of Concerns:** are HTTP, business rules,
        persistence, configuration, and presentation responsibilities
        kept at their established boundaries?
    -   **DRY:** is existing behavior reused where appropriate, without
        creating premature abstractions or hiding meaningful
        differences? Reuse across modules goes through the owner's
        exported service or port; DRY never justifies importing
        another module's repository.
    -   **Cohesion and coupling:** does each feature own its behavior,
        and are cross-feature dependencies limited to explicit
        application contracts?
    -   **Dependency direction:** do application services depend on
        ports rather than infrastructure implementations, with
        dependencies wired at the module boundary?
    -   **Authorization and scope:** are identity, membership, role,
        company scope, contract scope, and transaction invariants
        enforced by the backend?
    -   **Consistency:** does the change follow the closest compliant
        pattern and preserve existing project conventions, without
        copying anything listed in section 9?

7.  Correct violations introduced by the change. If a pre-existing
    violation blocks the work or is intentionally left untouched, list
    it in the completion report under **Pre-existing violations**,
    naming its section 9 entry, or proposing one if it isn't listed. Do
    not silently expand scope to refactor unrelated code.

8.  Do not claim architectural compliance merely because lint,
    type-checking, builds, or tests pass. Report the architectural
    review separately from automated validation.

9.  Run `pnpm --filter @contractflow/api test:architecture` whenever a
    change affects application-service dependencies, module boundaries,
    persistence ports, repository access, or transaction-context wiring.
    It covers only the three checks listed in section 3; review the
    change against the other boundary rules yourself, and say in the
    completion report which rules were checked by tooling and which by
    review.

Never invent APIs or architectural abstractions without checking the
code. Prefer the repository's proven structure over rules based on
hypothetical folders, classes, or packages.

## 8. Dependency direction

The intended dependency direction for new and refactored application
code is:

``` text
HTTP request
    ↓
Controller
    ↓
Application Service
    ↓
Application-level Persistence Port
    ↓
Repository Implementation (infrastructure)
    ↓
TypeORM
    ↓
Database
```

The application service depends on the port's contract, not on the
concrete TypeORM repository. The repository implementation fulfills that
contract; NestJS module/provider registration wires the implementation
to the port. Transaction-context factories and Unit of Work
implementations belong in the infrastructure boundary and must expose
application-level operations rather than leaking `EntityManager`,
`DataSource`, or `QueryRunner` into services.

This diagram describes the intended boundary for new code and deliberate
refactoring. It does not mean every feature must receive a new layer or
that existing features should be reorganized wholesale. Inspect the
feature's current structure and introduce only the abstractions needed
to preserve the boundary.

An existing legacy access pattern is not permission to repeat a known
architectural violation in new code. When working in an area that still
uses concrete repository injection or cross-module infrastructure
access, avoid adding to the violation and report the existing issue
(see section 7, item 7). Refactor it only when the user or the ticket
asks for that refactor, as its own change with its own tests. Section 9
lists the known cases.

The governing rule is to keep responsibilities clear, preserve module
ownership, direct dependencies toward application contracts, and enforce
authorization at the backend data boundary.

## 9. Known violations

Existing code that breaks the rules above. It works and stays until it
is deliberately refactored, but it is never a template (see
Precedence). Paths are relative to `apps/api/src/modules/`.

*Last checked against the code: 6 December 2026, branch
`feature/hse-inspections` at `57ceeea` with uncommitted changes.*

### 9.1 Services injecting concrete repositories instead of ports

Rule: section 3, "Application services... depend on application-level
persistence ports"; section 8.

-   `compliance/services/compliance-service.ts`
-   `contract/services/contract-access.service.ts`: also uses identity's
    `CompanyUserRepository` (see 9.2)
-   `contract/services/contract.service.ts`: also uses identity's
    `CompanyUserRepository` (see 9.2)
-   `cross-cutting/services/activity.service.ts`
-   `delivery/services/delivery.service.ts`
-   `identity/services/company/company-scope.service.ts`
-   `identity/services/company/company.service.ts`
-   `site-operations/services/site-operations.service.ts`

Compliant examples to copy instead: the incident, inspection, invoice,
payment, variation, milestone, and daily-log services, which depend on
ports and a Unit of Work.

### 9.2 Cross-module repository access

Rule: section 3, "Module boundaries and dependency management".

Context factories that build other modules' repositories:

| Factory | Builds repositories of |
| --- | --- |
| `delivery/repositories/milestone-workflow-context.factory.ts` | contract, cross-cutting, identity |
| `delivery/repositories/variation-workflow-context.factory.ts` | contract, cross-cutting, identity |
| `financial/repositories/invoice-context.factory.ts` | contract, cross-cutting, identity |
| `hse/repositories/incident-context.factory.ts` | contract, cross-cutting, identity, site-operations |
| `site-operations/repositories/daily-log-context.factory.ts` | contract, cross-cutting, identity |

These factories are otherwise the model for new workflow modules. Copy
their structure (ports, Unit of Work, scope handling) but obtain other
modules' data through those modules' exported services or ports.

Services that inject another module's repository:

-   `contract/services/contract-access.service.ts` and
    `contract/services/contract.service.ts` use identity's
    `CompanyUserRepository`.

Modules that export repositories:

-   `contract/contract-module.ts` exports `ContractRepository`,
    `ContractPartyRepository`, `ContractRoleAssignmentRepository`, and
    `ContractStatusHistoryRepository`.
-   `identity/identity.module.ts` exports `CompanyInvitationRepository`,
    `CompanyUserRepository`, and `CompanyAuditLogRepository`.

### 9.3 Reading other modules' tables

Rule: section 3, the entity relation exception.

-   `ContractPartyRepository.getCompanyPortfolioCounts`
    (`contract/repositories/contract-party.repository.ts`) reads
    `compliance_record`, `hse_incident`, `invoice`, and `milestone`
    directly for the company dashboard.

### Keeping this list current

-   Remove an entry in the same change that fixes it.
-   Never add an entry to make new code pass review. New code must
    comply; this list records what existed before the rule.
-   Update the "last checked" line whenever the list is re-verified.
