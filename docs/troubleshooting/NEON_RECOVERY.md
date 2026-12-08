# Neon Recovery Guide

This document covers common issues and recovery procedures for the imarapos POS application using Neon Postgres and Neon Auth.

## Database Recovery

### After Database Deletion

If the Neon database was deleted, the application needs reconfiguration:

1. **Update the `imarapos` database reference:**
   - Ensure the `DATABASE_URL` environment variable points to the correct database: `postgresql://amarapos...`

2. **Reset the `imarapos` database schema:**

   ```bash
   # Apply migrations to recreate the schema
   neon branch reset-to-parent dev
   ```

3. **Verify the auth schema exists:**

   ```sql
   -- Check the imarapos.neon_auth schema exists
   SELECT schema_name FROM information_schema.schemata
   WHERE schema_name = 'neon_auth';
   ```

4. **Verify the user table:**
   ```sql
   -- Check if user table exists
   SELECT * FROM imarapos.neon_auth.user LIMIT 5;
   ```

### Environment Variables Required

| Variable             | Description                        | Required |
| -------------------- | ---------------------------------- | -------- |
| `VITE_NEON_AUTH_URL` | Public auth URL for client-side    | Yes      |
| `NEON_AUTH_URL`      | Server-side auth URL               | Yes      |
| `NEON_AUTH_BASE_URL` | Base URL for auth API              | Yes      |
| `NEON_AUTH_JWKS_URL` | JWKS endpoint for JWT verification | Yes      |
| `DATABASE_URL`       | Neon Postgres connection string    | Yes      |

## Authentication Issues

### Email Signup Not Working

1. **Check environment variables:**

   ```bash
   echo $VITE_NEON_AUTH_URL
   echo $NEON_AUTH_URL
   ```

   Both should start with `https://` and point to your Neon Auth instance.

2. **Verify auth client configuration:**

   ```typescript
   // src/auth.ts
   const authUrl = import.meta.env["VITE_NEON_AUTH_URL"];
   // Should not be empty or point to auth.invalid
   ```

3. **Check trusted domains:**
   - In Neon Dashboard → Auth → Settings → Trusted Origins
   - Ensure `http://localhost:8080` (dev) and your production domain are listed

4. **Verify email confirmation flows:**
   - Users may need to confirm their email before account is fully active
   - Check the `users.confirmed_at` column in `imarapos.neon_auth.user`

### JWT Token Verification Fails

If `userIdFromToken` throws "Auth is not configured":

- Ensure `NEON_AUTH_URL` is set in server environment (not just `VITE_*` prefix)

If JWT verification fails:

1. Check that the token hasn't expired (tokens are 15 minutes)
2. Verify the issuer and audience match your auth URL origin
3. Ensure `NEON_AUTH_JWKS_URL` is accessible

## Neon Functions Deployment

### Build Configuration

The project uses Nitro preset for Neon Functions compatibility:

```typescript
// vite.config.ts
export default defineConfig({
  tanstackStart: { ... },
  nitro: {
    preset: "node",  // Required for Neon Functions
  },
});
```

### Deployment Steps

1. **Build the project:**

   ```bash
   npm run build
   ```

2. **Deploy to Neon Functions:**
   ```bash
   npx nitro deploy --server https://<your-endpoint>.neon.tech
   ```

### Common Deployment Errors

| Error                    | Cause                    | Fix                                     |
| ------------------------ | ------------------------ | --------------------------------------- |
| "preset not found"       | Missing nitro dependency | Ensure `nitro` is in devDependencies    |
| "server entry not found" | Wrong server entry point | `server: { entry: "server" }` in config |
| "module not found"       | Missing pg package       | Add `pg` as dev dependency              |

## Testing Email Signup

To test the email signup flow:

1. **Start the dev server:**

   ```bash
   npm run dev
   ```

2. **Open in browser:**

   ```
   http://localhost:8080
   ```

3. **Click "Create an account":**
   - Enter your name, email, and password
   - Check your email for confirmation link

4. **Verify user in database:**

   ```sql
   SELECT id, email, name, confirmed_at
   FROM imarapos.neon_auth.user
   WHERE email = 'your-email@example.com';
   ```

5. **Test login flow:**
   - Sign out and sign back in with the same credentials
   - Verify session persistence

## Rollback Procedures

### If Authentication Breaks After Deploy

1. **Rollback the deploy:**

   ```bash
   # Check previous deployment
   neon functions list-deploys --function <function-name>

   # Rollback to known good version
   neon functions rollback <function-name> --version <version-id>
   ```

2. **Or revert the commit:**
   ```bash
   git revert <commit-hash>
   git push origin main
   ```

## Getting Help

If issues persist:

1. Check the Neon logs:

   ```bash
   neon logs tail
   ```

2. Verify your branch status:

   ```bash
   neon branch status
   ```

3. For production issues, contact: support@imarapos.co.ke
