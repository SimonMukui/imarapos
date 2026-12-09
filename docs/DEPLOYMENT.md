# Deployment Documentation

## Git Workflow

| Step | Description |
|---|---|
| **Branch** | `main` is the production branch |
| **Remote** | `origin` → `https://github.com/SimonMukui/imarapos.git` |
| **Trigger** | Push to `main` or `prod` triggers GitHub Actions |
| **Vercel Deploy** | `vercel-deploy.yml` — triggered on push, requires `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` |
| **Neon Functions Deploy** | `neon-deploy.yml` — triggered on push, requires `NEON_FUNCTIONS_SERVER_URL` secret |

## Build Commands

| Command | Purpose |
|---|---|
| `npm ci` | Install dependencies (CI) |
| `npm run build` | Production build (Vite + TypeScript) |
| `npm run lint` | Lint check |
| `npx vitest run` | Run automated tests |

## Deployment Process

1. **Push to main** → GitHub Actions triggers
2. **Vercel deployment** → `vercel-action@v25` with `--prod` flag
3. **Neon Functions deployment** (if `NEON_FUNCTIONS_SERVER_URL` secret set) → `nitro deploy --server "$SERVER_URL"`
4. **Verify deployment** → Check Vercel dashboard, inspect deployed URL

## Deployment Verification

| Check | Command | Expected |
|---|---|---|
| **Root page** | `curl https://imarapos-puce.vercel.app/` | 200, KiooPOS SPA |
| **Auth route (curl)** | `curl https://imarapos-puce.vercel.app/auth` | 404 (expected, no JS) |
| **Vercel dashboard** | Deployment list | Latest deployment READY |
| **GitHub Actions** | `gh run list` | Successful runs |

## Rollback Procedures

1. Use Vercel dashboard → "Deployments" → select previous deployment → "Rollback"
2. Or push a previous commit SHA to main
3. Verify rollback by checking URL returns expected content

## Environment Variable Inventory

| Variable | Scope | Purpose | Source |
|---|---|---|---|
| `DATABASE_URL` | Server-side | Neon PostgreSQL connection | `.env.local` + Vercel prod env |
| `NEON_AUTH_URL` | Server-side | Neon Auth base URL | `.env.local` + Vercel prod env |
| `VITE_NEON_AUTH_URL` | Client bundle | Frontend auth URL (inlined at build) | `.env.local` + Vercel prod env |
| `NEON_AUTH_BASE_URL` | Server-side | Neon Auth base URL | `.env.local` |
| `NEON_AUTH_JWKS_URL` | Server-side | JWT JWKS endpoint | `.env.local` |
| `NEON_BRANCH` | Server-side | Neon branch name | `.env.local` |
| `NEON_BRANCH_ID` | Server-side | Neon branch ID | `.env.local` |
| `VERCEL_TOKEN` | CI only | Vercel API authentication | GitHub repo secrets |
| `VERCEL_ORG_ID` | CI only | Vercel organization ID | GitHub repo secrets |
| `VERCEL_PROJECT_ID` | CI only | Vercel project ID | GitHub repo secrets |
| `NEON_API_KEY` | CI only | Neon API key | GitHub repo secrets |
| `NEON_FUNCTIONS_SERVER_URL` | CI only | Neon Functions server URL | GitHub repo secrets |
| `VERCEL_OIDC_TOKEN` | CI only | OIDC token for Vercel | `.env.local` (Created by Vercel CLI) |

**Critical**: `VITE_*` variables are **exposed to the client bundle** and embedded at build time by Vite. Changing them requires a fresh production build and redeploy.

## Verification Checklist (Post-Deployment)

- [ ] Root page returns 200 with KiooPOS SPA
- [ ] `/auth` returns 404 via curl (expected)
- [ ] DevTools Console: no auth-related errors on page load
- [ ] `VITE_NEON_AUTH_URL` present in bundle (grep for the URL)
- [ ] Neon Auth trusted domain: `https://imarapos-puce.vercel.app`
- [ ] Signup form loads and accepts input
- [ ] Submit handler executes without "button does nothing" error
- [ ] Network request reaches Neon Auth endpoint
- [ ] Success toast appears on valid signup