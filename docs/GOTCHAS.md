# Gotchas — ImaraPOS

Recorded technical traps discovered during development. Add new entries immediately when discovered.

## Vite VITE_* Variables Are Exposed to Client

- **Observation**: `VITE_NEON_AUTH_URL` is embedded in the browser bundle at build time via `import.meta.env`
- **Impact**: Anyone can inspect the bundled JS to find this value; it's not a secret
- **Build change required**: Changing `VITE_NEON_AUTH_URL` requires `npm run build` + Vercel redeploy
- **Never place**: Database passwords, private signing keys, or server credentials in `VITE_` variables
- **Entry date**: 2026-12-09
- **Verified by**: Bundle grep confirming `ep-delicate-leaf-bdennwy4.neonauth...` string present in deployed output

## Changing Build-Time Variables Requires New Build + Deploy

- **Observation**: `VITE_*` variables are read by Vite during `npm run build` and inlined into the bundle
- **Impact**: Modifying `.env.local` `VITE_NEON_AUTH_URL` without rebuilding and redeploying has no effect on production
- **Verification**: `grep "ep-delicate-leaf-bdennwy4.neonauth" <(vercel build output)` must contain the new URL
- **Entry date**: 2026-12-09

## GitHub CLI Authentication Must Be Checked Before Relying on GitHub Actions

- **Observation**: `gh run list` and `gh run watch` require `gh auth login` or a `GH_TOKEN` environment variable
- **Impact**: Without authentication, GitHub Actions monitoring returns errors or empty results
- **Check**: `gh auth status` before depending on Actions event notifications
- **Entry date**: 2026-12-09

## Neon Auth URLs and Neon Functions Invocation URLs Are Different Configuration Concepts

- **Observation**: `NEON_AUTH_URL` (base URL for JWT verification via JWKS) ≠ `NEON_FUNCTIONS_SERVER_URL` (Neon Functions deployment URL)
- **Current architecture**: Frontend → direct fetch to Neon Auth managed service; Neon Functions not used
- **Historical**: `NEON_FUNCTIONS_SERVER_URL` was previously reported as configured; the `neon-deploy.yml` workflow exits with error if missing
- **Impact**: Setting `NEON_FUNCTIONS_SERVER_URL` does not affect the current auth flow; the current architecture uses direct frontend → Neon Auth, not Functions
- **Entry date**: 2026-12-09

## Database Connectivity Does Not Prove Authentication Works

- **Observation**: A successful `psql` connection via `DATABASE_URL` or `neon db connect` confirms Neon PostgreSQL reachability
- **Impact**: Does not verify that `BetterAuthReactAdapter` → `fetch(VITE_NEON_AUTH_URL)` → Neon Auth managed service works
- **Remaining blocker**: Browser-level signup test required to confirm auth flow
- **Entry date**: 2026-12-09

## A 404 Must Be Traced to the Correct Service and Route Before Being Classified as Expected

- **Observation**: `curl https://imarapos-puce.vercel.app/auth` returns 404
- **Root cause**: Vercel SPA catch-all `/^/(.*)` → `/$1` rewrites `/auth` to `/`, returning `index.html`
- **But**: Auth does NOT go through Vercel `/auth` route; it goes directly from browser via `BetterAuthReactAdapter` → `fetch(VITE_NEON_AUTH_URL)` → Neon Auth managed service
- **Classification**: 404 via curl is **expected** (no JS execution), not a bug
- **Entry date**: 2026-12-09

## Presence of GitHub Secret Does Not Prove Workflow Consumes It Correctly

- **Observation**: `NEON_FUNCTIONS_SERVER_URL` secret exists in GitHub repo secrets
- **Impact**: Secret presence ≠ workflow actually uses it; workflow may exit before reaching deployment step
- **Verification**: Check GitHub Actions run logs — does the `NEON_FUNCTIONS_SERVER_URL` step execute, or does it exit early with "secret is not set!"?
- **Entry date**: 2026-12-09

## Vite `import.meta.env` Is Only Available After Build

- **Observation**: `import.meta.env.VITE_NEON_AUTH_URL` is undefined in local development without Vite's build-injection
- **Impact**: Code using `import.meta.env.VITE_NEON_AUTH_URL` directly (without Vite config) will be `undefined`
- **Fix**: `.env.local` must have the variable, and it must be used within a Vite/Vite-powered dev server
- **Entry date**: 2026-12-09

## Neon Auth Trusted Domain Must Match Exactly

- **Observation**: The trusted domain in Neon Auth must be `https://imarapos-puce.vercel.app` with:
  - `https://` prefix
  - No trailing slash
  - Exact match with the production Vercel origin
- **Impact**: Even a tiny difference (space, missing `s`, trailing slash, different case) causes 403 INVALID_ORIGIN
- **Verification**: In Neon Console → Authentication → Configuration → Domains, the entry must match exactly
- **Entry date**: 2026-12-09

## BetterAuthReactAdapter Must Be Called as a Factory Function

- **Observation**: `BetterAuthReactAdapter({ fetchOptions: { credentials: "include" } })` — must be called as a factory function with `new` or as a function invocation
- **Impact**: Passing the adapter import directly (without calling it) or using it as a bare import breaks auth client initialization
- **Code**: `src/auth.ts:8` — `adapter: BetterAuthReactAdapter({ fetchOptions: { credentials: "include" } })` — confirmed correct
- **Entry date**: 2026-12-09

## Vercel Catch-All Route Must Come After `/auth` and `/well-known/jwks.json`

- **Observation**: Vercel route order matters — `/auth(.*)` and `/.well-known/jwks.json` MUST come before the catch-all `/^/(.*)` → `/$1`
- **Impact**: If catch-all is first, it rewrites `/auth` to `/`, breaking the BetterAuthReactAdapter's ability to reach the Neon Auth endpoint via the frontend
- **Fix applied**: `vercel.json` routes reordered; `/auth(.*)` and `/.well-known/jwks.json` now before catch-all
- **Entry date**: 2026-12-09

## NEVER Force-Push Without Explicit Authorization

- **Observation**: Force-pushing rewrites history and can discard other team members' work
- **Impact**: Loss of commits, conflicts, difficult recovery
- **Policy**: Use `git push` only; never `--force` unless explicitly authorized
- **Entry date**: 2026-12-09

## NEVER Commit Secrets

- **Observation**: `.env.local` contains real credentials (DATABASE_URL with auth, VERCEL_OIDC_TOKEN)
- **Impact**: Committing `.env.local` exposes all embedded secrets to the Git history
- **Policy**: `.env.local` is gitignored; never add it to commits
- **Entry date**: 2026-12-09

## Successful Local Build Does Not Establish Production Functionality

- **Observation**: `npm run build` passing, TypeScript typecheck passing, and `npx vitest run` passing
- **Impact**: None of these verify that the deployed, production-facing application works
- **Remaining**: Production verification at the deployed URL is required
- **Entry date**: 2026-12-09

## Neon Auth Domain Configuration and Vercel Route Fix Must Both Be Present

- **Observation**: Both the Neon Auth trusted domain AND the Vercel route reordering are required
- **Impact**: Either one alone is insufficient — the domain mismatch causes 403, the catch-all rewrite causes the BetterAuthReactAdapter path to be wrong
- **Both must be verified**: 
  1. Neon Console → Domains → `https://imarapos-puce.vercel.app` listed exactly
  2. `vercel.json` → `/auth(.*)` and `/.well-known/jwks.json` before `/^/(.*)`
- **Entry date**: 2026-12-09