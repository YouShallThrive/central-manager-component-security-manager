# Security Manager containment rollout

## Do not merge directly to production

This fixes previously anonymous callable business functions, removes generic settings reads, and rejects all legacy inbound SSO/admin credentials. Runtime configuration and the matching Central Manager issuer change are prerequisites. A normal code deployment without them deliberately fails closed and will interrupt access.

No historical secret value is required for this rollout. Do not fetch, copy, compare, or use it.

## Required configuration, independently for staging and production

Configure the self-hosted **Convex backend**, not merely the frontend builder:

- `SECURITY_MANAGER_ALLOWED_EMAILS`: comma-separated exact verified workspace member emails, using the current trusted roster. Include the legitimate owner. No domain-wide wildcard. `@test.local` is always denied. Changes revoke access on the next business request.
- `SECURITY_MANAGER_SESSION_NOT_BEFORE`: containment timestamp in Unix **milliseconds**, greater than all pre-containment session creation times. Older sessions fail authorization even if their JWT is otherwise valid. Do not advance this on every deploy.
- `SECURITY_MANAGER_SSO_SECRET`: new cryptographically random key, shared only with the current Central Manager's dedicated Security Manager issuer. Never fall back to the exposed suite key. Use distinct staging and production keys.
- `SECURITY_MANAGER_ADMIN_SECRET`: a separate new random key for the five admin HTTP routes. Never use an SSO key here.
- `SECURITY_MANAGER_CREDENTIAL_SYNC_SECRET`: separately provisioned, fresh credential accepted by Server Management for `/api/credentials`. Missing configuration disables credential pulls without using the old env/DB credential. Keep local mirrored accounts/sites; missing upstream accounts no longer trigger automatic deletion.
- `SERVER_MANAGEMENT_URL`: retain the verified trusted upstream URL.

Remove the obsolete database `sso_shared_secret` setting only through an authorized server-side maintenance operation, without printing its value. Rotate/revoke its acceptance in the upstream service separately. Removing a setting or changing this consumer alone cannot prove upstream revocation. Do not alter the ten legacy Spaces as part of this repository rollout.

## Dependency and staged release

1. Back up backend data and runtime configuration through the deployment owner's secure tooling. Never put configuration values in PRs, logs, screenshots, or artifacts.
2. Merge/deploy the additive Central Manager issuer support to staging. It must preserve approved-user checks, enforce the same exact member roster, emit `aud: "security-manager"` and a numeric expiry no more than five minutes ahead, and sign with the dedicated staging key. Non-Security Manager launch paths retain their current behavior.
3. Provision all new staging backend configuration. Verify presence and key separation without logging values.
4. Merge this PR into `staging`. Existing `.github/workflows/deploy.yml` deploys backend and frontend automatically. Inspect both backend completion and the frontend actually served, not only a successful Actions status.
5. In a clean browser, confirm anonymous dashboard routes show no data. Independently exercise raw `/api/query`, `/api/mutation`, and `/api/action`: settings generic reads must be unavailable; sites, stats, vulnerabilities, account metadata, logs, fix plans/status, writes, scans and syncs must deny. A 200 HTTP transport containing a Convex error is still denial; verify response semantics and no data/side effect.
6. Confirm a nonmember, test identity, deleted/expired session and pre-containment session cannot read or write. Do not obtain or reuse the historical key to test invalidation. Synthetic wrong-key tests and verification that there is no shared-key fallback establish the code boundary.
7. Have the owner sign in through Central Manager's real launcher in the browser. Check dashboard/site/vulnerability/activity/account/settings reads, password sign-in/reset where applicable, and the fresh session boundary. Validate manual sync/scan only with approved controlled fixtures or documented non-destructive staging data; never invoke staging fixes against client sites for security QA.
8. Confirm scheduled sync/scan/PHP entry points remain internal and do not depend on a user session. Confirm staging has no Slack webhook. The existing Slack retry/acknowledgement tests must stay green.
9. Only after staging authorized and unauthorized QA, repeat configuration and issuer deployment with distinct production keys, then merge staging into main. Nick has approved production containment after staging QA; the release must remain attended.
10. Repeat clean-browser denial and actual owner-launch workflow on production. Record exact deployed commit, served frontend asset, endpoint results, and unchecked paths.

## Rollback

Do not restore the old anonymous endpoints, public test provider, exposed SSO/admin key, or old sessions to resolve a login problem. Retain the authorization boundary and repair issuer/configuration, or put the app behind an independently verified access gate while investigating. Preserve all application data.

## Known deployment access limit at preparation

The available worker has no deployment secrets. GitHub exposes prior successful self-hosted deployments, but secret metadata and runner inventory access returned 403 during the audit, and no direct Coolify connection was available. A reviewed PR is **not** proof that new runtime configuration has been provisioned or that staging/production is secured. Report this blocker to the coordinating parent, not external people.
