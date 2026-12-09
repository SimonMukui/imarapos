# Debugging — ImaraPOS

## Browser Console Diagnostics

### Signup Flow Debugging

1. **Open DevTools** → `F12` or `Ctrl+Shift+I`
2. **Go to Auth/signup page** at `https://imarapos-puce.vercel.app/auth`
3. **Open Console tab**
4. **Submit the form** with test credentials
5. **Look for these logged events** (if instrumentation is added):
   - `[signup] submit fired`
   - `[signup] validation passed`
   - `[signup] calling authClient`
   - `[signup] result`
   - `[signup] error`

### Network Inspection

1. **In DevTools**, go to **Network** tab
2. **Enable "Preserve log"** (click the arrow next to "Stop")
3. **Submit the form**
4. **Click the request** to view details
5. **Check**:
   - **Request URL**: Should be `https://ep-delicate-leaf-bdennwy4.neonauth.c-8.us-east-2.aws.neon.tech/imarapos/auth`
   - **Request Method**: `POST`
   - **Status Code**: `200` (success), `403` (INVALID_ORIGIN), `404`, etc.
   - **Response**: Key fields (redact credentials)
   - **Timing**: Request → Response

### Common Error Patterns

| Error | Meaning | Fix |
|---|---|---|
| **403 INVALID_ORIGIN** | Browser Origin doesn't match Neon Auth trusted domain | Remove/re-add `https://imarapos-puce.vercel.app` in Neon Auth → Configuration → Domains |
| **CORS preflight blocked** | Same as INVALID_ORIGIN — CORS preflight failed | Remove/re-add trusted domain |
| **Network error / DNS fail** | `VITE_NEON_AUTH_URL` incorrect or not resolved | Verify env var, redeploy |
| **500 Internal Server** | Neon Auth internal issue | Check Neon dashboard, wait and retry |
| **Timeout** | Request not reaching Neon Auth | Check network, verify VITE_NEON_AUTH_URL |

### JWKS Verification

1. **Visit JWKS endpoint directly**:
   ```
   https://ep-delicate-leaf-bdennwy4.neonauth.c-8.us-east-2.aws.neon.tech/imarapos/auth/.well-known/jwks.json
   ```
2. **Expected**: JSON response with EdDSA public key keys
3. **If 404**: Neon Functions not deployed or route misconfigured
4. **If 200**: JWKS available for JWT verification

### Neon Auth Dashboard Checks

1. **Go to**: Neon Console → Projects → `imarapos-pos` → Authentication → Configuration → Domains
2. **Verify**:
   - `https://imarapos-puce.vercel.app` is listed (exact match, with `https://`, no trailing slash)
   - Production branch is selected
   - Auth is enabled for the production branch
3. **If missing**: Add the domain exactly as shown

### Server-Side Diagnostics

1. **Test JWT verification** directly:
   ```bash
   # Set the token from a browser signup attempt
   TOKEN="eyJhbGci..."
   # Run node with the verify-token module
   node -e "
     const { userIdFromToken } = require('./src/server/verify-token');
     userIdFromToken('$TOKEN').then(id => console.log('User ID:', id)).catch(e => console.error('Error:', e.message));
   "
   ```
2. **Check DATABASE_URL connectivity**:
   ```bash
   npx neon db connect "$DATABASE_URL"
   ```

## Vercel Logs

1. **Go to**: Vercel Dashboard → `imarapos` → Deployments
2. **Click latest deployment** → "View Logs"
3. **Look for**:
   - Build errors
   - Runtime errors
   - Environment variable warnings
   - Function errors

## GitHub Actions Logs

1. **Go to**: GitHub → `imarapos` → Actions
2. **Click latest run** → inspect logs
3. **Look for**:
   - Build success/failure
   - Deployment status
   - Neon Functions deployment
   - Environment variable availability

## Step-by-Step Debug Checklist

### Phase 1 — Verify Configuration
- [ ] `VITE_NEON_AUTH_URL` in `.env.local` matches production value
- [ ] `VITE_NEON_AUTH_URL` is inlined in deployed bundle (grep for the URL)
- [ ] Neon Auth trusted domain `https://imarapos-puce.vercel.app` listed exactly
- [ ] Vercel routes: `/auth(.*)` and `/.well-known/jwks.json` before catch-all
- [ ] All env vars present in Vercel production dashboard

### Phase 2 — Local Build Verification
- [ ] `npm run build` passes
- [ ] `npm run lint` passes
- [ ] `npx vitest run` passes
- [ ] TypeScript typecheck passes

### Phase 3 — Browser Signup Test
- [ ] Open `https://imarapos-puce.vercel.app` in browser
- [ ] Navigate to Auth/signup page
- [ ] Submit test email/password/name
- [ ] **Observe result**:
  - ✅ Success toast "Your account is ready" → Done
  - ❌ 403 INVALID_ORIGIN → Remove/re-add trusted domain
  - ❌ Other error → Check DevTools Console for specific message
  - ❌ Button does nothing → Check if handler is connected

### Phase 4 — Post-Signup Verification
- [ ] User account appears in Neon console
- [ ] Session established (welcome back on signin)
- [ ] Protected routes require authentication
- [ ] Refresh preserves session
- [ ] Logout works

### Phase 5 — NEON_FUNCTIONS_SERVER_URL
- [ ] Secret set in GitHub repo: `Settings → Secrets → Actions`
- [ ] Value: `https://ep-delicate-leaf-bdennwy4.compute.c-8.us-east-2.aws.neon.tech`
- [ ] If not needed for current architecture: note as "not used"
- [ ] If Neon Functions needed: trigger deployment via push to main