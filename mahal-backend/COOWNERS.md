# Two-owner household pilot

Apply migration `supabase/migrations/20270102002000_mahal_coowners.sql` following accounts migration. No changes to existing auth accounts, household ownership, email verification, registration, or invitation roles occur by applying the schema itself. It replaces the original at-most-one-owner index with a nonunique owner lookup; the two-owner cap is enforced while holding the existing household row lock and only the checked RPC can change a member to owner. Direct client table mutation remains denied.

## API
- Existing `mahal_households.owner_id` is the sole protected primary-owner identity. Both primary and additional owner have membership role `owner`. The UI should label them separately using the authenticated user's ID and household owner_id.
- `mahal_set_co_owner(p_household uuid,p_member uuid,p_role text)`: owner role promotes an already-verified, existing nonprimary member (at most two owner roles). The editor or viewer value demotes an existing additional owner; use ordinary role RPC for ordinary members. First verify user identity and intended recipient, show the primary owner an explicit confirmation for full access to member administration and household data, and do not call automatically.
- `mahal_remove_co_owner(p_household uuid,p_member uuid)`: primary owner only; removes another owner and revokes any pending invitation tied to the recipient's email. Does not delete their Auth identity; private device data is undisturbed. Show explicit confirmation before use.
- Existing `mahal_invite` allows editor/viewer only. Both owner roles can manage ordinary members, but existing ordinary role/removal RPCs reject any owner target. The additional owner cannot grant another owner, remove or demote primary or themselves, or transfer primary ownership.
- No API accepts a primary ownership transfer. Deleting the primary Auth account remains a separate high-impact administrative operation that cascades the household under the original schema and must not be done casually.

## Safe registration sequence for an existing household
1. Intended partner verifies their own sign-in email; never use administrator auto-confirm on a real user.
2. Partner accepts the owner-issued email-bound editor invite in their own account.
3. Primary owner signs in and intentionally chooses Make additional owner for that verified membership.
4. Check that both accounts have role owner, primary identity unchanged, and the intended member is the only additional owner. Neither can alter primary ownership.
5. No financial snapshots need to be opened or uploaded to complete the workflow.

## Testing
Run `tests/coowners-integration.sql` only on a disposable/test Supabase environment. It creates five fictional Auth accounts and two households then rolls back. Verify primary protected, role cap, existing owner controls, co-owner ordinary member management, unauthorized elevation, demote/remove, audit and tenant isolation. Local mocked tests are not PostgreSQL integration evidence. A live family household must not be used as a test fixture.
