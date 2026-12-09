# Auth Troubleshooting Guide

## Architecture

```
browser → BetterAuthReactAdapter() → fetch(VITE_NEON_AUTH_URL) → Neon Auth (managed service)
```

**Explicitly stated:** Vercel's `/auth` route is NOT part of this flow. Authentication requests go directly from the browser to the external Neon Auth managed service via `fetch`. The `/auth` path on Vercel is irrelevant.

## Why `curl https://imarapos-puce.vercel.app/auth` Returns 404 (and Why It's Not a Bug)

- Your app is a SPA (TanStack Router)
- When Vercel receives a request to `/auth` with no matching server route, it returns `index.html` (the SPA fallback)
- `curl` does not execute JavaScript, so it sees the raw HTML returned by the server
- The actual authentication request is sent by `BetterAuthReactAdapter` on the frontend via `fetch` to `VITE_NEON_AUTH_URL`
- This request does **not** go through Vercel's `/auth` path at all
- **Treating the 404 as a bug is the root cause of false completions**

## Three Configuration Invariants That Must Hold

| Invariant | Required Value | Source |
|-----------|---------------|--------|
| `VITE_NEON_AUTH_URL` exact value | `https://ep-delicate-leaf-bdennwy4.neonauth.c-8.us-east-2.aws.neon.tech/imarapos/auth` | `.env.local` + Vercel Production env |
| Trusted domain exact format | `https://imarapos-puce.vercel.app` (with `https://`, no trailing slash) | Neon Auth → Configuration → Domains |
| Adapter called as factory | `BetterAuthReactAdapter({ fetchOptions: { credentials: "include" } })` | `src/auth.ts:8` |

## Build-Time Inlining Gotcha

- `VITE_*` environment variables are **baked at build time** by Vite
- Changing env vars **requires a fresh production build** and redeploy
- To verify: grep the deployed bundle for the `ep-delicate-leaf-bdennwy4.neonauth...` string
- If absent, the env var wasn't inlined → run `vercel --prod` after fixing env vars

## Debug Checklist (Phase 4 Table)

| Browser observation | Root cause | Fix |
|---|---|---|
| **403 INVALID_ORIGIN** / CORS preflight blocked | Trusted domain mismatch | Remove and re-add `https://imarapos-puce.vercel.app` exactly in Neon Auth → Configuration → Domains |
| Request URL wrong / DNS fail | `VITE_NEON_AUTH_URL` wrong or not inlined | Fix env var, redeploy with `vercel --prod` |
| Network request succeeds, but UI shows error | App code parsing response wrong | Check response handler |
| **Success + toast** ("Your account is ready") | **Done** — configuration is correct | — |

## Note on `NEON_FUNCTIONS_SERVER_URL`

- **Not used in current architecture**
- Current architecture: frontend → direct to Neon Auth managed service
- If Neon Functions are added later, obtain real URLs via `neon functions get <slug> -o yaml`
- The GitHub secret `NEON_FUNCTIONS_SERVER_URL` is irrelevant for the current flow

## Code Comment

Add a short comment above `createAuthClient` in `src/auth.ts`:

```typescript
// See docs/auth-troubleshooting.md for auth configuration invariants and troubleshooting
import { createAuthClient } from "@neon/auth";
import { BetterAuthReactAdapter } from "@neon/auth/react/adapters";
```

## Debug Checklist (Build-Time Assertion)

Add a build-time assertion that fails if `VITE_NEON_AUTH_URL` is undefined or doesn't end with `/imarapos/auth`:

```bash
# In package.json scripts or a dedicated validation script
if [ -z "${VITE_NEON_AUTH_URL}" ]; then
  echo "ERROR: VITE_NEON_AUTH_URL is not set"
  exit 1
fi
if [[ "${VITE_NEON_AUTH_URL}" != *"/imarapos/auth" ]]; then
  echo "ERROR: VITE_NEON_AUTH_URL must end with /imarapos/auth"
  exit 1
fi
```

Or as a Vitest test:
```typescript
import { describe, it, expect } from 'vitest'

describe('auth config', () => {
  it('VITE_NEON_AUTH_URL is set and contains /imarapos/auth', () => {
    const url = import.meta.env.VITE_NEON_AUTH_URL
    expect(url).toBeDefined()
    expect(url).toContain('/imarapos/auth')
  })
})
```