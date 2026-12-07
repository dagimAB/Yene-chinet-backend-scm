# Backend documentation

The backend repository holds the source code and technical documents of the API.

| Item | Location |
|---|---|
| Source code | `src/` |
| OpenAPI contract | `src/docs/openapi.json` |
| Prisma schema and migrations | `prisma/` |
| Tests | `tests/` |
| Project SCM documents (SCMP, CI register, CR log, baselines) | `Yene-chinet-frontend-scm/docs/scm/` |
| Requirements, design, user guide, reports | `Yene-chinet-frontend-scm/docs/` |
| Release notes | `Yene-chinet-frontend-scm/releases/` |

This repository uses the two-repository structure defined in the SCMP: the frontend
repository (FE) holds the project documents and releases, while this backend repository
(BE) holds the server source and tests. Together they provide the `/src`, `/tests`, `/docs`
and `/releases` structure required by the assignment.
