# Yene-chinet-backend-scm

Backend API for the **Yene-Chinet** logistics and freight platform, maintained as part of the
Software Configuration Management (SCM) mini-project.

- Repository: `Yene-chinet-backend-scm` (referred to as **BE** in the SCMP and CI register)
- Frontend repository: `Yene-chinet-frontend-scm` (referred to as **FE**, formerly **HUB**)
- Stack: Node.js, Express, TypeScript, Prisma, PostgreSQL, Redis

## Configuration items in this repository

| CI ID | Item | Location |
|---|---|---|
| YC-SRC-001 | Backend API (routes, controllers, services, auth) | `src/` |
| YC-SRC-002 | Driver matching module | `src/modules/` |
| YC-SRC-003 | Pricing module | `src/modules/` |
| YC-DES-004 | API contract (OpenAPI document) | `src/docs/openapi.json` |
| YC-DBS-001 | Prisma schema | `prisma/schema.prisma` |
| YC-DBS-002 | Prisma migrations | `prisma/migrations/` |
| YC-DBS-003 | Seed script and pricing seed data | `prisma/seed.ts` |
| YC-TST-002 | Backend tests (Jest) | `tests/` |
| YC-CFG-001 | Environment template and validation | `.env.example`, `src/validations/` |
| YC-CFG-002 | Docker files | `Dockerfile`, `docker-compose.yaml`, `entrypoint.sh` |
| YC-CFG-003 | Lock file | `package-lock.json` |
| YC-CFG-004 | GitHub Actions workflow | `.github/workflows/` |

The backend source, Prisma schema, tests and Docker files are added on the
`feature/backend-core` branch by the Backend Developer. This `main` branch holds the SCM
scaffolding that baseline **BL1** is built on.

## Setup

```bash
npm install
cp .env.example .env      # fill in local values; never commit .env
npx prisma generate
npx prisma migrate dev
npm run dev
```

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Start the API with nodemon |
| `npm run build` | Compile TypeScript |
| `npm start` | Run the compiled server |
| `npm test` | Run Jest tests |
| `npm run prisma:migrate` | Create/apply migrations |
| `npm run seed` | Seed the database |

## SCM references

- SCMP and CI register: `Yene-chinet-frontend-scm/docs/scm/`
- Baseline and release tags: `BL1`, `BL2`, `BL3`, `v1.0`, `v1.1`
- Branch model: `main` only is long-lived; work happens on `feature/*` and `cr/*` branches.

## Security

No secrets are stored in this repository. Real `.env` files, Firebase service-account
files and signing keystores are excluded through `.gitignore`; only templates such as
`.env.example` are configuration items.
