# Environment Variable Inventory

## Read Locations

| Location | Contains |
|---|---|
| `.env.local` | All development local variables (9 vars) |
| `.env.vercel` | Vercel-specific configuration |
| `.env.example` | Example variable definitions (not loaded) |
| Vercel Dashboard | Production environment variables (injected at deploy) |
| GitHub Actions Secrets | CI-only secrets (not in `.env.local`) |

## Variable Inventory

| Variable | Prefix | Scope | Purpose | Build-time | Runtime | Validation |
|---|---|---|---|---|---|---|
| `DATABASE_URL` | None | Server-side | Neon PostgreSQL connection string | No | Yes | Must contain `postgresql://` and valid Neon host |
| `NEON_AUTH_URL` | None | Server-side | Neon Auth base URL for JWT verification | No | Yes | Must start with `https://` and end with `/imarapos/auth` |
| `VITE_NEON_AUTH_URL` | `VITE_` | **Client bundle** | Frontend auth URL — embedded at build time | **Yes** (inlined) | No (build only) | Must end with `/imarapos/auth`; undefined breaks auth |
| `NEON_AUTH_BASE_URL` | None | Server-side | Alias for Neon Auth URL | No | Yes | Must match `NEON_AUTH_URL` |
| `NEON_AUTH_JWKS_URL` | None | Server-side | JWT JWKS endpoint URL | No | Yes | Must be `${NEON_AUTH_URL}/.well-known/jwks.json` |
| `NEON_BRANCH` | None | Server-side | Neon branch name | No | Yes | Expected: `production` |
| `NEON_BRANCH_ID` | None | Server-side | Neon branch ID | No | Yes | Expected: `br-rapid-haze-bdheccxi` |
| `VERCEL_TOKEN` | None | CI only | Vercel API token for deployments | N/A | N/A | Required for `vercel-deploy.yml` |
| `VERCEL_ORG_ID` | None | CI only | Vercel organization ID | N/A | N/A | Required for `vercel-deploy.yml` |
| `VERCEL_PROJECT_ID` | None | CI only | Vercel project ID | N/A | N/A | Required for `vercel-deploy.yml` |
| `NEON_API_KEY` | None | CI only | Neon API key for CLI | N/A | N/A | Required for `neon-deploy.yml` |
| `NEON_FUNCTIONS_SERVER_URL` | None | CI only | Neon Functions server invocation URL | N/A | N/A | Required for `neon-deploy.yml`; value: `https://ep-delicate-leaf-bdennwy4.compute.c-8.us-east-2.aws.neon.tech` |
| `VERCEL_OIDC_TOKEN` | None | CI only | OIDC token (Created by Vercel CLI) | N/A | N/A | Set automatically by Vercel |

## Critical Warnings

1. **`VITE_*` variables are exposed to the client**:
   - `VITE_NEON_AUTH_URL` is inlined into the browser bundle at build time
   - Anyone can inspect the bundled JS to find this value
   - Changing requires `npm run build` + Vercel redeploy

2. **Build-time vs Runtime**:
   - `VITE_NEON_AUTH_URL`: Read at build time via `import.meta.env`, embedded in bundle
   - `NEON_AUTH_URL`, `NEON_AUTH_JWKS_URL`: Read at runtime via `process.env` on the server
   - Never place secrets in `VITE_` variables

3. **Vercel vs GitHub Actions**:
   - Variables in Vercel Dashboard are injected at deploy time
   - Variables in GitHub repo secrets are available to GitHub Actions workflows
   - A variable present in GitHub Secrets is NOT automatically available in Vercel
   - Both environments may need the same variable configured separately

4. **Missing `.env.example`**:
   - Repository has `.env.example` but it is 108 bytes (likely incomplete)
   - Do not rely on it for variable documentation

5. **`.env.vercel` exists** — check its contents for Vercel-specific overrides