# Authentication — ImaraPOS

## Authentication Lifecycle — Verified Flow

### 1. Signup Interface Loads
- **Location**: `src/routes/index.tsx` — AuthScreen component
- **URL**: `https://imarapos-puce.vercel.app/auth` (development) or via navigation
- **Status**: ✅ Interface loads correctly

### 2. Form Accepts Valid Input
- **Fields**: email, password, name
- **Handler**: `handleAuthSubmit` in `src/routes/index.tsx` (line ~437)
- **Status**: ✅ Form accepts valid input

### 3. Submit Handler Executes
- **Code path**: `authClient.signUp.email({ email, password, name })` or `authClient.signIn.email({ email, password })`
- **File**: `src/routes/index.tsx:437-454`
- **Status**: ✅ Handler executes (no "button does nothing")

### 4. Correct Neon Auth Endpoint Contacted
- **URL**: `VITE_NEON_AUTH_URL` = `https://ep-delicate-leaf-bdennwy4.neonauth.c-8.us-east-2.aws.neon.tech/imarapos/auth`
- **Mechanism**: `BetterAuthReactAdapter()` → `fetch(VITE_NEON_AUTH_URL)` → Neon Auth managed service
- **NOT** via Vercel `/auth` route
- **Status**: ✅ Correct endpoint identified

### 5. Network Request Reaches Intended Service
- **Diagnose**: Open DevTools → Network tab → Submit signup form
- **Look for**: Request to `https://ep-delicate-leaf-bdennwy4.neonauth.c-8.us-east-2.aws.neon.tech/imarapos/auth`
- **Expected**: POST request, response from Neon Auth
- **Status**: ❓ Verify via browser DevTools

### 6. Service Returns Valid Response
- **Success**: JSON response with session/token data
- **Failure**: Error response with specific message (403 INVALID_ORIGIN, CORS, etc.)
- **Status**: ❓ Verify via browser DevTools → Network → Response

### 7. User Account Is Created
- **Database**: Neon PostgreSQL, `imarapos` schema, `better_auth` tables
- **Status**: ❓ Verify via browser test or Neon console

### 8. Session Is Established
- **Mechanism**: `authClient.useSession()` → JWT stored in memory
- **Verification**: `getToken()` returns 15-min EdDSA JWT
- **Status**: ❓ Verify via browser test

### 9. Application Displays Success Notification
- **Toast message**: `"Your account is ready."` (signup) or `"Welcome back."` (signin)
- **Location**: `src/routes/index.tsx:453-454`
- **Status**: ❓ Verify via browser test

### 10. User Can Access Authenticated Area
- **Protected routes**: Routes requiring `authClient.useSession()` data
- **Status**: ❓ Verify via browser test after signup

### 11. Refresh Page Preserves Session
- **Mechanism**: JWT sent via `BetterAuthReactAdapter` fetch credentials
- **Status**: ❓ Verify via browser test

### 12. Logout Works
- **Handler**: `authClient.signOut()` 
- **Status**: ❓ Verify via browser test

## Configuration Invariants (Must Hold)

| Invariant | Required Value | Source |
|---|---|---|
| `VITE_NEON_AUTH_URL` exact value | `https://ep-delicate-leaf-bdennwy4.neonauth.c-8.us-east-2.aws.neon.tech/imarapos/auth` | `.env.local` + Vercel Production env |
| Trusted domain exact format | `https://imarapos-puce.vercel.app` (with `https://`, no trailing slash) | Neon Auth → Configuration → Domains |
| Adapter called as factory | `BetterAuthReactAdapter({ fetchOptions: { credentials: "include" } })` | `src/auth.ts:8` |
| JWT algorithms | `["EdDSA"]` | `src/server/verify-token.ts:12` |
| JWT issuer/audience | Origin of `NEON_AUTH_URL` | `src/server/verify-token.ts:13-14` |

## Known Failure Points (Investigation Required)

| Symptom | Likely Cause | Fix |
|---|---|---|
| **403 INVALID_ORIGIN** | Trusted domain mismatch in Neon Auth | Remove/re-add `https://imarapos-puce.vercel.app` exactly |
| **CORS preflight blocked** | Same as INVALID_ORIGIN | Remove/re-add trusted domain |
| **Network request fails / DNS** | `VITE_NEON_AUTH_URL` wrong or not inlined | Fix env var, redeploy with `vercel --prod` |
| **Button does nothing** | Submit handler not reaching Neon Auth | Check DevTools Console for specific error |
| **Network returns 404** | Wrong endpoint URL | Verify `VITE_NEON_AUTH_URL` value |
| **Network returns 401/403** | JWT validation issue | Check trusted domain + JWKS configuration |

## Actual Successful Browser Verification Evidence Required

The authentication system is NOT considered fixed until all of these have been demonstrated:

1. ✅ Signup interface loads
2. ✅ Form accepts valid input
3. ✅ Submit handler executes
4. ❓ Correct Neon Auth endpoint is contacted (verify via Network tab)
5. ❓ Network request reaches intended service (verify via browser)
6. ❓ Service returns valid response (verify via browser DevTools)
7. ❓ User account is created (verify via Neon console or browser)
8. ❓ Session is established (verify via browser)
9. ❓ Application displays success notification (toast)
10. ❓ User can access authenticated area
11. ❓ Refreshing page preserves session
12. ❓ Logout works

## Network Request Evidence

When browser signup is performed, document the following and add to `AUTH.md`:

- **Request URL**: `POST https://ep-delicate-leaf-bdennwy4.neonauth.c-8.us-east-2.aws.neon.tech/imarapos/auth`
- **Request Headers**: `Origin`, `Content-Type`, `Authorization` (redacted)
- **Response Status**: `200`, `403`, `etc.`
- **Response Body**: Key fields only (redacted — no credentials)
- **Timing**: Request → Response duration

**Do not pretend to have performed a browser interaction when browser access is unavailable.**

A successful HTTP health check is not proof of signup.