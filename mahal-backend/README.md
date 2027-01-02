# Mahal private accounts and household sync (backend V1)

This package is **source ready**, not a provisioned or production-verified Supabase project. The existing offline Mahal app is independent of it. No real family data, auth credentials, service-role keys, API keys, paid AI requests, or project changes were used to build/test this package.

## Files
- `supabase/migrations/20270102000000_mahal_accounts.sql`: private households, memberships, documents, invitation and audit RPCs, RLS, rate-limit table.
- `mahal-cloud-client.js`: UMD browser/client adapter; inject a pinned locally hosted Supabase JS v2 `createClient` and Mahal's current `validate`.
- `supabase/functions/mahal-buddy/index.ts`: optional AI Edge Function; disabled until explicitly enabled and configured on the server.
- `tests/cloud-client.test.cjs`, `tests/buddy.test.cjs`: offline Node tests with fake connector/provider. 12 passing.
- `tests/security-integration.sql`: real SQL test in a disposable Supabase project. Creates throwaway users and rolls back; **not executed locally** because Postgres/Supabase CLI and a verified project were unavailable.

## Roles and isolation
| Capability | Owner | Editor | Viewer | Other / anonymous |
|---|---|---|---|---|
| Read household and state | Yes | Yes | Yes | No |
| Save a state revision | Yes | Yes | No | No |
| List own membership | Yes | Yes | Yes | No |
| See all member records and joined email | Yes | No | No | No |
| Create/revoke email-bound invitations | Yes | No | No | No |
| Demote/remove non-owner members | Yes | No | No | No |
| Read metadata audit | Yes | No | No | No |
| Optional AI Buddy | Yes | Yes | No | No |

A user can create up to five households; joining requires a 256-bit one-time code, correct verified email, and expiry within 48 hours. Issuing another invite for that email revokes previous pending codes. Invite hashes are never returned. There is only one immutable owner in V1; deleting the owner's auth account via an authorized admin cascades the household, so require explicit consent and an export before any such admin action. Owner transfer, user self-service data-export/deletion, billing, moderation, abuse monitoring and operational backups are separate release requirements before commercialization. The quoted membership email is the verified email at joining, not guaranteed to remain the user's current account email.

Server-side RPC ownership/role checks and non-recursive RLS policies enforce the table; the UI is not a security boundary. Every household write is serialized through its row lock. The document revision and JSON schema versions are separate. Save expected revision 0 creates the initial cloud record only if none exists; later saves must match the revision read. Conflict returns a version and `ok:false` without overwriting and no automatic retry. Audit records include only actor, event, revision and related identifiers, no household financial content. Direct member table writes, invite hash reads and AI quota reads are denied.

## Deployment with user's Supabase account
1. Create or choose a separately authorized Supabase project (do not upgrade or spend; choose the free tier if available and sufficient). Record region, project URL and only its public/publishable key. Never place admin/service-role or provider keys in GitHub, browser JS, app config, chat logs, or test files.
2. Apply migration in a disposable Supabase test project first. Test script `tests/security-integration.sql` is for a privileged SQL editor there and rolls back. Verify actual PostgREST calls with two accounts from different households and owner/editor/viewer; test unauthenticated rejection, invite email matching/expiration/revocation, cross-tenant reads/writes, stale CAS, concurrent saves and membership removal. Perform a deliberate failure test before enabling the real project. Then apply the same migration on the authorized project.
3. In Auth configure email/password registration with confirmed email mandatory. Register allowed URL and exact Auth redirect such as `https://jtflowops.com/financetracker/`; no arbitrary wildcard. Use account confirmation and reset password links. Test email delivery and rate limits; add custom SMTP and abuse controls for public signup before selling.
4. The public app shell may be cached by its service worker, but never cache Supabase auth, REST responses, AI requests, private household data, invitation codes, or account pages via the service worker. Use only the user session's bearer token. Follow auth signout on shared devices.
5. To enable online functionality, host a pinned Supabase JS v2 browser bundle and load `mahal-cloud-client.js` in the existing app, with public config only. Keep Accounts UI behind feature flag or configuration absence; no account is required for the existing local user to keep using their groceries, cash, meals or bills.

```js
const cloud = MahalCloud.create({
  url: "https://YOUR-PROJECT.supabase.co",
  publishableKey: "sb_publishable_...PUBLIC_KEY_ONLY...",
  createClient: supabase.createClient,
  validateState: Mahal.validate
});
await cloud.signIn(email, password);
const households = await cloud.listHouseholds();
const remote = await cloud.readDocument(householdId);
// Never call save on load, login, device cache change, or automatic deployment.
// Explicit "Upload this selected local copy to Household X" confirmation only:
const result = await cloud.saveDocument({
  householdId, expectedVersion: remote.version, state: confirmedLocalState,
  explicitConsent: true
});
if (result.conflict) { /* preserve both local and remote; show version and reconcile */ }
```

### Safe local/remote UX
- Default state `mahal.finance.v1` remains untouched (personal offline file).
- Login or invite acceptance never automatically uploads existing data or switches financial records. First choose a household, see remote summary/revision, export local backup, then explicitly choose to import cloud snapshot or upload the reviewed local snapshot. For a newly created household the remote state is empty; still ask before the initial upload.
- Separate household-specific local working copies and revision metadata by authenticated user ID + household ID. On sign out or switching households hide/clear the cloud working copy and token; do not show another user's state as the local personal file. Do not cache downloaded financial docs in browser/service worker without explicit opt-in and a clear device lock warning. In V1 safest is memory-only cloud state, with independent existing offline mode.
- On conflict, keep the current local unsynced data and allow export, retrieve remote only on explicit action, show the choice of reviewed merge or newer version. Never automatically overwrite or rebase. A second click should not duplicate transactions. Confirm generation of one revision at a time. Disable sync controls for viewer; backend independently rejects unauthorized writes.
- Account registration and invitations are private, but the static web-app address is public. Do not sell as production-ready until the role isolation and deletion/retention workflows have been tested.

## Optional Mahal Buddy (online)
The standalone helper sends **only** a confirmed question (max 1,000 characters) and optionally up to 21 explicitly selected meal names. No entire meal plans, transaction tables, credit amounts, family identity, storage keys or credentials. Avoid placing sensitive data in the question. The server verifies auth with Supabase and requires an owner/editor household role. It reserves an allowance before any provider call (10 per user, 30 per household, 100 globally per UTC day). This guards basic quota but does not guarantee a currency budget; a publicly sellable system needs stronger anti-abuse controls and a provider spending cap. The function never fetches the household documents and never writes actions. It returns short advice and at most five draft grocery additions, strictly validated. The client previews each and confirms before applying local (and separately confirms cloud sync). Do not execute model output as code or interpret it as authority.

The Edge Function is disabled by default. To deploy after user's explicit approval, configure `MAHAL_ALLOWED_ORIGINS` to exact production origins, `MAHAL_AI_MODEL` to the chosen supported structured-output model, `OPENAI_API_KEY` server-only through Supabase secrets, and only then `MAHAL_AI_ENABLED=true`. Set a spending limit before enabling. Supabase provides SUPABASE_URL and SUPABASE_ANON_KEY to server code. Keep function JWT verification enabled where supported; the function independently validates the caller token through the Auth API and never trusts a client-supplied user/role. Use the existing offline voice/text helper as default until online credentials and permissions are actually verified.

This is an app-specific AI feature, **not** access to the user's authenticated Talos/ChatGPT conversation or stored memories.

## Verification
```sh
node --test tests/*.test.cjs
# Run the SQL fixture only on an isolated Supabase test database after migration.
```
Actual database RLS/auth, Supabase email delivery, cross-device sync save/restore, real Edge Function deployment and real provider calls must be validated before production use.
