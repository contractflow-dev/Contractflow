# ContractFlow

ContractFlow is a monorepo for an oil and gas contract operations platform. The repository combines a NestJS API, a Next.js frontend, shared contract types, and the infrastructure needed to run the app locally.

## Repository structure

- `apps/api`: NestJS REST API built with TypeORM and PostgreSQL.
- `apps/web`: Next.js frontend for the dashboard and user-facing workflows.
- `packages/contracts-schema`: shared API contract types and enums (`@contractflow/contracts-schema`).
- `packages/ui`: shared UI components.
- `infra`: Docker Compose setup for local PostgreSQL, Mailpit, S3-compatible object storage, Redis, and the containerised app.
- `apps/api/Dockerfile`, `apps/web/Dockerfile`: production images (see `apps/api/README.md`, "Deployment").
- `render.yaml`: deployment configuration for Render.

## Application architecture

ContractFlow follows a simple monorepo structure:

- The backend exposes API endpoints under the `/api` prefix.
- The frontend consumes the API and renders operational dashboards.
- Shared contract types live in `packages/contracts-schema` so both apps can rely on the same API contract.
- Local services are defined in `infra/docker-compose.yml` so the application can run without external dependencies.

## Prerequisites

- Node.js 22 (the version used by the Docker images, CI and Render)
- pnpm 9, through Corepack (`corepack enable`; the version is pinned in `package.json`)
- Docker Desktop or Docker Engine with Compose v2

## Local development setup

1. Start the backing services (PostgreSQL, Redis, Mailpit, object storage):

```bash
docker compose -f infra/docker-compose.yml up -d
```

Mailpit captures every email the API sends; view it at `http://localhost:8025`.
If a native PostgreSQL already uses port 5432, set `POSTGRES_PORT` (for
example `POSTGRES_PORT=5433`) and use that port in `DATABASE_URL`.

2. Install workspace dependencies:

```bash
pnpm install
```

3. Create the environment files from the examples:

```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
```

4. Prepare the local document bucket (once):

```bash
pnpm --filter @contractflow/api storage:init:local
```

5. Apply database migrations and start both apps:

```bash
pnpm --filter @contractflow/api migration:run
pnpm dev:api
pnpm dev:web
```

6. Open the app in the browser:

- Web app: `http://localhost:3000`
- API base URL: `http://localhost:3001/api`

## Running the containerised app (Docker)

`pnpm dev:docker` builds and runs the production images of the web app and
API, together with their backing services. It uses host ports from
`infra/dev-docker.env` (web 3100, API 3101), so it can run alongside
`pnpm dev`.

```bash
pnpm dev:docker
```

| Service | URL from your browser | Notes |
| --- | --- | --- |
| Web | `http://localhost:3100` | Production build of `apps/web` |
| API | `http://localhost:3101/api`, health at `http://localhost:3101/health` | Production build of `apps/api` |
| Mailpit | `http://localhost:8025` | Verification and invitation emails |
| Object storage | `http://localhost:9000` | S3 API (VersityGW), bucket `contractflow-local` |
| PostgreSQL | `localhost:5432` (`POSTGRES_PORT`) | `contractflow` / `contractflow` |

Startup order is enforced with health checks: PostgreSQL → `migrate` (runs
pending migrations, then exits) → `object-storage-init` (creates the bucket
and CORS rule, then exits) → API → web. The Docker API always uses the local
object storage, never the production bucket.

Common commands (always pass the env file and profile so the ports match):

```bash
COMPOSE="docker compose -f infra/docker-compose.yml --env-file infra/dev-docker.env --profile app"

$COMPOSE ps                      # status and health
$COMPOSE logs -f api web         # follow logs
$COMPOSE up -d --build web       # rebuild after code changes (same as pnpm dev:docker)
$COMPOSE stop                    # stop, keep containers and data
$COMPOSE down                    # remove containers, keep data volumes
$COMPOSE down -v                 # also delete all local data (database, files)
```

Data lives in the named volumes `postgres_data` and `object_storage_data` and
survives `stop` and `down`. Only `down -v` deletes it. Mailpit keeps messages
in memory only.

`NEXT_PUBLIC_API_URL` is compiled into the web image at build time. To point
the containerised web app at another API, set it and rebuild:
`NEXT_PUBLIC_API_URL=http://localhost:3101 pnpm dev:docker`.

Object storage replaces MinIO, which no longer publishes public container
images. VersityGW (Apache-2.0, pinned to `v1.10.0`) implements the S3 features
ContractFlow uses: presigned URLs, SHA-256 checksums and bucket CORS.

## Common workspace scripts

From the repository root:

```bash
pnpm build        # build every workspace package
pnpm lint         # lint every workspace package
pnpm dev          # web, api and the Docker web app together
pnpm dev:docker   # containerised app only
```

## Current project status

This repository is structured as a working monorepo scaffold for ContractFlow. The API and web app are in place, and the shared contract layer is intentionally lightweight and ready to expand as the application grows.
