# Account UI pilot (SDK-free)

Files: `mahal-account-ui.js`, `mahal-account-ui.css`, `tests/account-ui.test.cjs`. The pilot is separate from the offline Mahal state and is usable even before Supabase is configured (shows a clear not-connected state).

Public frontend integration:
1. Copy just the JS and CSS into the versioned app's public asset directory (for example, `mahal-account-ui-v1.js` and CSS). Keep the SQL, server-only AI endpoint, docs and tests outside public/.
2. Load the script and stylesheet from the same app origin. Include them in the service worker's **static asset** cache only. Never intercept Supabase auth/REST/function network requests.
3. On Account view entry, create an empty container and mount:

```js
const accountView = MahalAccount.mount({
  container: document.querySelector('#mahal-account'),
  config: window.MAHAL_ACCOUNT_CONFIG || {},  // empty means "not connected"
  getLocalState: () => state,                 // read only; module clones/validates
  validateState: Mahal.validate
});
```

Config uses only the HTTPS Supabase URL and verified **public anon or publishable** key. `redirectTo` must be the exact authorized production URL (default current origin/path). Use no secrets. Supabase Auth requires email confirmation enabled; allow only exact redirect. The pilot handles Supabase implicit signup/recovery fragment tokens when mounted, so route to the Account view on app load if `location.hash` contains an `access_token` and allowed `type=signup|recovery|email`, rather than leaving a sensitive fragment in browser history. Do not log the fragment. The module strips it immediately. For the default account launch integrate the module only on deliberate navigation, and invoke `accountView.destroy()` on leaving the view; it clears remote and pending state from the UI, but a tab-scoped session stays until signout or expiry. On exit from Account with an unsaved proposal remind the user to export if needed. It never reads account data on an offline-only screen.

The API stores only account session token/expiry in tab-scoped sessionStorage; the offline file isn't read until the user chooses Review local snapshot. The remote snapshot and pending upload are memory-only. Local backup export is still the ordinary existing Mahal local feature; account download is a separate action. Explicitly review local snapshot and checkbox confirmation before each upload; stale CAS conflicts preserve the reviewed pending state for export/cancel, never silently replace. UI allows owner/editor upload; viewer read/download only. Supabase independently enforces all roles. Create/accept household, create/list/revoke invitations, owner member role edits/removal, signout, password reset are connected to the migration RPCs; no automatic invitation email sending. Share one-time invite codes only with the intended person.

**Pilot limitation:** not a live collaborative cloud editor. Users can review/upload the current local snapshot and download a cloud snapshot for explicit import later, without overwriting original local records on login. A future in-memory multi-user editing mode or per-household local storage should be a separate release after cross-device CAS and role-revocation integration tests. No account configuration is deployed by these source files.

Local verification: `node --test tests/*.test.cjs` (18 tests including six direct-auth/REST mock tests). Test live registration, email confirmation, login/logout/recovery, tenant isolation, viewer restrictions, revoked access, concurrent conflict, cross-device restore and PWA behavior on an authorized disposable project before release. Do not sell as production-ready yet.
