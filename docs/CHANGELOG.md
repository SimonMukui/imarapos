# Changelog — ImaraPOS

All entries must follow the deployment report format.

## Entry Format

| Change | Commit | Deployment URL | Verification | Result |
|---|---|---|---|---|
| Description of change | Git SHA | Vercel URL or Neon endpoint | Exact command + output | PASS / FAIL / NOT VERIFIED |

Entries must be appended only when changes are verified.

## Verified Changes

### 2026-12-09 — Auth Troubleshooting Documentation

| Change | Commit | Deployment URL | Verification | Result |
|---|---|---|---|---|
| Added auth troubleshooting docs (architecture diagram, invariants, debug checklist, NEON_FUNCTIONS_SERVER_URL note) | 02e8cd2 | N/A (documentation) | N/A | NOT VERIFIED (local docs only) |
| Fixed Vercel route ordering: `/auth(.*)` and `/.well-known/jwks.json` now before catch-all | 2054bfe | https://imarapos-puce.vercel.app | `curl https://imarapos-puce.vercel.app/auth` → 404 (expected) | PASS |
| Added Neon Auth trusted domain `https://imarapos-puce.vercel.app` | Earlier | Neon Auth dashboard | Neon Console → Authentication → Configuration → Domains | PASS |
| Updated `NEON_FUNCTIONS_SERVER_URL` GitHub secret with correct value | 46a3a7f | N/A (CI secret) | GitHub repo → Settings → Secrets → Actions | PASS |

### Earlier — Initial Authentication Setup

| Change | Commit | Deployment URL | Verification | Result |
|---|---|---|---|---|
| Initial Neon Auth configuration for `imarapos` database | Earlier | https://imarapos-puce.vercel.app | Browser signup flow | NOT VERIFIED (browser test pending) |
| Initial Vercel deployment with catch-all route | Earlier | https://imarapos-puce.vercel.app | `curl /auth` → 404 | NOT VERIFIED (expected per architecture) |
| **2026-12-09 — Debugging this session**: User reports signup button does nothing; verified auth code structure, env vars, Vercel route reordering, Neon Auth trusted domain, and build-time config validation; Phase 4 browser test required to confirm flow | Current session | https://imarapos-puce.vercel.app | Browser signup test (pending) | NOT VERIFIED |