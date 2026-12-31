# PG Buddy AI development handoff

## Current production URL (supersedes older deployment notes below)

The canonical frontend origin is `https://pgbuddy.vkishnu141.workers.dev`. Configure `VITE_APP_URL` and the Supabase Edge Function `APP_BASE_URL` to this origin. Keep `https://pgbuddys.vercel.app` temporarily in `PROPERTY_APP_ORIGINS`, Supabase Auth redirect URLs, and relevant R2 CORS rules while the old deployment redirects to Cloudflare; preserve all existing local and Capacitor origins. Update Supabase Auth's Site URL to the Cloudflare origin. No database URL migration is required: generated property QR URLs are persisted and must retain their current tokens and destinations until the old-host redirect is in place.

## Phase 4 targeted corrections — consolidated into M27 and M28

The three requested corrections are consolidated directly into M27 (`20261224000000_tenant_onboarding_and_allocation.sql`) and M28 (`20261225000000_tenant_private_media.sql`). No separate M29 migration exists. No M1–M26 objects are modified. The user-confirmed hosted baseline is M1–M26 manually applied, 32 public tables, 32 RLS-enabled tables, 7 Edge Functions and 2 R2 buckets. Migration ledger reconciliation remains pending.

### Corrections applied

1. **M27 onboarding source authorization** — `tenant_onboarding_inventory_v1` and `tenant_onboarding_quote_v1` now determine the onboarding source and pass it to `_tenant_property`. MANUAL onboarding preserves the existing owner authorization and allows authorized owners of approved properties even when unpublished. QR onboarding continues to require approved, published and eligible properties. Existing account, deletion-job, approval and owner checks are unchanged.

2. **M27 QR allocation revalidation** — `tenant_onboarding_allocate_v1` retains mandatory owner authorization and the existing property/request/identity/room/bed locking order. QR requests additionally call `_tenant_property(...,false)` to revalidate public property eligibility before active-stay creation or bed allocation. MANUAL behavior and the existing idempotent response for already-approved requests remain unchanged.

3. **M28 cleanup starvation** — `service_tenant_media_cleanup_v1` now selects only onboardings containing at least one genuinely eligible media row. The outer `EXISTS` applies the same media status, upload/finalization expiration, retention and stay-preservation conditions as the inner selection. Expired drafts without eligible media no longer consume the batch limit. REMOVED/FAILED replacement media remains deletable with a stay, VERIFIED media stays protected for retained stays, and DELETING rows remain retryable.

Existing protections preserved: atomic bed allocation, one-active-stay constraint, inventory/pricing, consent, media verification, account eligibility, RLS policies, service-role permissions, private media access, exact object keys and bounded cleanup. No public-bucket or prefix-wide deletion is introduced.

### Known limitation: unclaimed manual tenant identity

Manual onboarding records (`source='MANUAL'`) have no `user_id` until the tenant claims via `tenant_claim_stay_v1`. Until claiming, globally unique tenant identity cannot be guaranteed — two manual records at different properties could represent the same person. The duplicate-detection heuristic in `tenant_onboarding_allocate_v1` checks matching `mobile` or `email` within the same property only. Cross-property deduplication requires a future identity-linking workflow.

### Deployment sequence (two migrations only)

```powershell
# 1. Apply M27
Get-Content -Raw .\supabase\migrations\20261224000000_tenant_onboarding_and_allocation.sql | Set-Clipboard

# 2. Apply M28
Get-Content -Raw .\supabase\migrations\20261225000000_tenant_private_media.sql | Set-Clipboard
```

Required Edge Function secrets (set before deploying tenant media functions):

```powershell
supabase secrets set R2_TENANT_BUCKET_NAME=pgbuddy-tenant-private --project-ref qqohknxtrqgaycwlaqia
supabase secrets set R2_TENANT_ACCESS_KEY_ID=<key> --project-ref qqohknxtrqgaycwlaqia
supabase secrets set R2_TENANT_SECRET_ACCESS_KEY=<secret> --project-ref qqohknxtrqgaycwlaqia
supabase secrets set TENANT_DRAFT_RETENTION_DAYS=7 --project-ref qqohknxtrqgaycwlaqia
supabase secrets set TENANT_REJECTED_RETENTION_DAYS=30 --project-ref qqohknxtrqgaycwlaqia
```

Deploy tenant media Edge Functions (first deployment only):

```powershell
supabase functions deploy tenant-media-upload-url --project-ref qqohknxtrqgaycwlaqia
supabase functions deploy tenant-media-confirm --project-ref qqohknxtrqgaycwlaqia
supabase functions deploy tenant-media-read-url --project-ref qqohknxtrqgaycwlaqia
supabase functions deploy tenant-media-cleanup --project-ref qqohknxtrqgaycwlaqia
```

### Files changed for Phase 4 consolidation

1. `supabase/migrations/20261224000000_tenant_onboarding_and_allocation.sql` (M27 — source authorization and QR allocation revalidation)
2. `supabase/migrations/20261225000000_tenant_private_media.sql` (M28 — cleanup selection)
3. `docs/AI_DEVELOPMENT_HANDOFF.md`
4. `docs/IMPLEMENTATION_STATUS.md`

### Remaining validation

Source review only; no SQL was executed. Verify: MANUAL inventory/quote access for authorized owners of unpublished approved properties; QR inventory/quote publication guard; QR allocation public-eligibility revalidation; cleanup of REMOVED/FAILED media with an active stay; VERIFIED media preservation; and retry of failed DELETING operations. No tests, builds, lint, Docker, hosted SQL, or deployment were performed.

### Tenant media R2 credential fix

**Root cause confirmed:** `R2_TENANT_ACCESS_KEY_ID` (and potentially other env vars) contained trailing newline characters from Supabase secret storage, producing `%0A%0A` in the `X-Amz-Credential` parameter of presigned PUT URLs. This caused HTTP 400 from Cloudflare R2 and a browser CORS error (`net::ERR_FAILED`, no `Access-Control-Allow-Origin` header).

**Fix in `supabase/functions/_shared/tenant-media.ts`:**

- All env vars in `privateR2()` now use `.trim()`: `R2_TENANT_BUCKET_NAME`, `R2_TENANT_ACCESS_KEY_ID`, `R2_TENANT_SECRET_ACCESS_KEY`, `R2_ENDPOINT`, `R2_REGION`.
- `TENANT_DRAFT_RETENTION_DAYS` and `TENANT_REJECTED_RETENTION_DAYS` trimmed before `Number()` conversion.
- Property credential fallback (`|| Deno.env.get('R2_ACCESS_KEY_ID')` / `|| Deno.env.get('R2_SECRET_ACCESS_KEY')`) removed. Only dedicated `R2_TENANT_ACCESS_KEY_ID` and `R2_TENANT_SECRET_ACCESS_KEY` are accepted.
- `noInternalWs()` guard rejects credentials containing internal whitespace or control characters before the S3 client is constructed. Malformed credentials fail with a safe configuration error before any signed URL is generated.
- Bucket isolation check trims `R2_BUCKET_NAME` and `R2_APPROVED_BUCKET_NAME` before comparison.
- No credentials appear in logs or error responses.

**CORS:** `_shared/http.ts` `preflight`/`isAllowedOrigin`/`corsHeaders` are unchanged and correct. OPTIONS is handled before auth and business logic. `PROPERTY_APP_ORIGINS` drives the allowlist. No wildcard policy introduced.

**Edge Functions requiring redeployment** (all four share `_shared/tenant-media.ts`):

```powershell
supabase functions deploy tenant-media-upload-url --project-ref qqohknxtrqgaycwlaqia
supabase functions deploy tenant-media-confirm --project-ref qqohknxtrqgaycwlaqia
supabase functions deploy tenant-media-read-url --project-ref qqohknxtrqgaycwlaqia
supabase functions deploy tenant-media-cleanup --project-ref qqohknxtrqgaycwlaqia
```

**External configuration required:** Re-set `R2_TENANT_ACCESS_KEY_ID` and `R2_TENANT_SECRET_ACCESS_KEY` in Supabase secrets without trailing newlines. Verify all other tenant secrets are clean. Cloudflare bucket-level CORS must allow PUT/GET/HEAD/DELETE from the frontend origin; this is externally configured and unchanged by this fix.

---

## Phase 3 continuation — M24–M26 source complete

M24 (`20261221000000_property_module_edit_completion.sql`), M25 (`20261222000000_property_operational_inventory.sql`), and M26 (`20261223000000_property_food_save_and_inventory_status_guard.sql`) are all present in the working tree. Their hosted application status is not independently known. M23 is documented below as prepared, not applied; hosted migration history remains unreconciled. Do not apply, reapply, deploy, or infer migration status from these source files. Reconcile hosted history first.

### Completed source corrections (this continuation)

All seven items from the task scope are confirmed complete in source. Four additional targeted defects were corrected in M26:

1. **Obsolete 4-param overload removed** — M26 drops `owner_save_property_module_v1(uuid,text,uuid,jsonb)` without `DROP CASCADE`. The only authoritative authenticated signature is `owner_save_property_module_v1(uuid,text,uuid,jsonb,timestamptz)`.

2. **Mandatory revision timestamp validation** — M24 and M26 both require `p_expected_revision_updated_at timestamptz` and reject null. `propertyApi.ts` `saveOwnerPropertyModule` passes `expectedRevisionUpdatedAt` to both `owner_save_property_food_module_v1` and `owner_save_property_module_v1`. The module read returns `revisionUpdatedAt`; the editor refreshes it after each save.

3. **Explicit null/false/empty preservation** — M24's `property_module_snapshot_compat_v1` uses key-existence checks (`? key`) throughout instead of `NULLIF` fallbacks, so explicit JSON null and false values survive snapshot compatibility.

4. **Numeric floor ordering** — M25 `property_floors` has an integer `display_order` column; `list_property_inventory_v1` orders floors by `display_order::numeric, name, id`. Room, sharing and bed ordering uses stable text-key plus UUID.

5. **FOOD validation and M22 approval compatibility** — M26 creates `owner_save_property_food_module_v1` with a clean validation path (no misplaced disabled-food branch inside the menu loop). The public `owner_save_property_module_v1` wrapper routes FOOD to this dedicated function. M26 also wraps `owner_save_property_draft_v5` with a narrow unavailable-food adapter that supplies temporary valid enum values only for null fields before delegating to the M19/M22 normalizer. `propertyApi.ts` routes FOOD saves to `owner_save_property_food_module_v1` directly.

6. **Inventory capacity, authorization, pricing and archive protections** — M26 replaces `_guard_property_inventory` with strengthened guards: inactive/archived floors block active rooms and beds; inactive/archived rooms block active beds; sharing capacity cannot be reduced below existing room capacity; room capacity cannot exceed sharing capacity. The `_inventory_authorize` write path locks the property row and checks owner identity, approval status, deletion jobs and active account. Pricing inherits through bed to room to sharing to property defaults via `_property_bed_pricing` view. Archive is blocked for occupied/reserved inventory.

7. **Module UI wiring** — Manage Beds uses `PropertyInventoryPanel` via `OwnerManageBedsPage`. Food & Mess, PG Rules, Facility Settings and Property Settings route through `OwnerPropertyEditPage` to `OwnerPropertyModulePage` to the module-scoped editor. `inventoryApi.ts` calls `get_public_property_inventory_v2` for public inventory (daily rent ranges included). `PublicInventorySummary` renders both monthly and daily rent ranges. RESERVED is not selectable in the editor; the `NOT VALID` constraint in M26 rejects new/updated RESERVED values without failing existing rows.

**Additional defects corrected in M26 (this continuation):**

- **Bed label duplicates** — `owner_create_inventory_beds_v1` now skips any auto-generated label that already exists among non-archived beds in the room (case-insensitive, trimmed), advancing the sequence suffix until a free label is found. `owner_save_inventory_bed_v1` now enforces the same uniqueness constraint on manual label edits, raising `23505` on conflict. Bed UUIDs and codes remain immutable.
- **Room archival lifecycle** — `_guard_property_inventory` now requires all beds to be archived before a room can be archived (not just non-INACTIVE beds). Inactive rooms block available/occupied beds but allow INACTIVE and MAINTENANCE beds. `owner_archive_inventory_v1` now pre-checks child cleanup order with clear messages before the trigger fires: floors require all rooms archived, rooms require all beds archived, sharing types require no non-archived rooms.
- **Floor archival lifecycle** — `_guard_property_inventory` now requires all rooms to be archived before a floor can be archived. Deactivating a floor still only blocks active rooms.
- **Bed reactivation under inactive parent** — `_guard_property_inventory` now blocks clearing `archived_at` or setting a non-INACTIVE status on a bed whose room or floor is inactive or archived.
- **`nearbyFacilities` alias precedence** — `get_public_property_detail_v4` now checks `nearby_facilities` (snake_case, written by module saves) before `nearbyFacilities` (camelCase, legacy alias). Explicit empty arrays remain empty; explicit null is handled by the existing contract.

### M24–M26 SQL and manual sequence

All three source migrations are present. No SQL was executed. After fresh hosted migration reconciliation, apply only the missing migrations in timestamp order:

1. `20261220000000_public_property_qr_read_contract.sql` (M23), if not already applied.
2. `20261221000000_property_module_edit_completion.sql` (M24), if not already applied.
3. `20261222000000_property_operational_inventory.sql` (M25), if not already applied.
4. `20261223000000_property_food_save_and_inventory_status_guard.sql` (M26), after M24 and M25.

These are source-order instructions only. Copy commands for manual review:

```powershell
Get-Content -Raw .\supabase\migrations\20261220000000_public_property_qr_read_contract.sql | Set-Clipboard
Get-Content -Raw .\supabase\migrations\20261221000000_property_module_edit_completion.sql | Set-Clipboard
Get-Content -Raw .\supabase\migrations\20261222000000_property_operational_inventory.sql | Set-Clipboard
Get-Content -Raw .\supabase\migrations\20261223000000_property_food_save_and_inventory_status_guard.sql | Set-Clipboard
```

M26 adds no tables, columns, RLS policies or Edge Functions. No Edge Function redeployment is required for M26. M26 source adds: `owner_save_property_food_module_v1`, `get_public_property_inventory_v2`, a replacement `owner_save_property_draft_v5` wrapper, a replacement `_guard_property_inventory`, a replacement `owner_save_property_module_v1` public wrapper, and a `NOT VALID` check constraint on `property_beds`. No tests, lint, build, browser automation, hosted SQL, deployment or R2 operation was run in this continuation.

### Remaining limitations

- M24/M25/M26 SQL requires staging SQL validation and authenticated owner/Admin checks before deployment. No runtime or hosted behavior is claimed.
- Existing RESERVED bed rows, if any, are not validated or altered by the `NOT VALID` constraint. Owners can release a legacy row; inspect staging data before validating the constraint.
- Tenant inventory is public-safe availability/rent/facility summary only. Tenant assignments, reservations, payments and occupancy management remain out of scope.
- No room photo subsystem or inventory-specific Edge Function was added.
- The `owner_save_property_draft_v5` rename chain: M16 defines `_legacy`, M19 defines the public wrapper with `create or replace`, M26 renames the M19 version to `_compat_v1` and creates a new narrow unavailable-food adapter wrapper. This chain must be applied in order; do not skip M19 before M26.

## Permanent QR distribution completion — M23 prepared, not applied

This section supersedes the older M20 deployment instructions below. The user reports M1–M22 applied, M22 approval/publication working, 27 tables, 7 Edge Functions and 2 R2 buckets. Hosted state and migration history were not independently checked. Do not rerun M1–M22 or use an indiscriminate database push. Reconcile hosted migration history before applying only M23 manually. No hosted SQL, deployment, R2 request, secret update, automated test, lint, production build, Docker or browser automation was performed for this work.

### Architecture and workflow

M20 remains the sole QR identity system. Successful revision activation/publication is followed by `generatePropertyQr`: validate `APP_BASE_URL`, reserve the existing permanent token/claim through the service-role RPC, render a 1024×1024 PNG with error correction Q and four-module quiet zone, reauthorize the upload claim, upload to public `pgbuddy`, and commit metadata through the existing completion RPC. READY is returned only after completion. Existing READY tokens and stored URLs are reused. Approval responses now include `qrStatus` or a nonfatal `qrError`; the admin page displays configuration/generation warnings without treating a successful approval as a failure.

The shared helper rejects malformed origins, HTTP, localhost/IP literals and reserved/example placeholder domains. `property-qr-generate` returns a specific configuration message for missing/invalid `APP_BASE_URL`. Existing APPROVED/PUBLISHED PGs (including the reported PG-2026-000005) can use Generate QR without reapproval or photo uploads. Active Super Admin and AAL2 checks remain in the Edge Function and database. Retry reuses the M20 token/key/lease protections; no rotation or replacement action exists.

R2 object: `properties/{property_id}/qr/{permanent_token}.png`. Content-Type remains `image/png`; Cache-Control remains `public, max-age=31536000, immutable`. The separate private staging bucket is unchanged. No images are stored in PostgreSQL. `qr_image_url` is the public PNG URL; `qr_onboarding_url` is the persisted `APP_BASE_URL/#/join-pg/{token}` URL. All existing QR columns, claims and deletion protections remain unchanged. Suspension/unpublication/archive preserve the image and identity while public reads/resolution fail closed. The unchanged permanent-delete workflow removes the exact validated QR key.

### Dashboards, sharing and printing

- Super Admin: list status displays Not Generated / Generating / Ready / Failed; list and details open the shared dialog with Generate/Retry only when eligible. Successful QR codes expose sharing/download/copy/print, never regeneration.
- Owner: My Properties, property details and the existing QR Onboarding tab use owner-authorized APIs. The QR tab now uses paginated server summaries instead of generating a second demo QR containing a property ID. Its unrelated joining-request/manual onboarding screens remain unchanged. Owners cannot write QR metadata.
- Tenant: Explore and property details use one bounded batch read per page, then the same shared dialog. No per-card QR metadata fetches or image downloads. Public metadata is rechecked when the dialog opens. My PG uses local demo stay state, not an actual backend membership, so no membership QR was attached there. Unrouted legacy owner page files remain untouched; active routes use `src/features/properties`.
- `PropertyQrDialog` retains native dialog keyboard/focus behavior, responsive layout, white QR backing, skeletons, errors and 44px controls. Main dialog copy supports English, Telugu and Hindi; tenant language follows the existing tenant preference and other roles follow the auth profile language. Surrounding dashboard copy and backend diagnostic messages retain existing English behavior.
- On dialog open, fetch the existing public PNG into a File; the Share QR click uses `navigator.canShare({files})` and `navigator.share`. Preloading preserves the user gesture. Unsupported/CORS-blocked image sharing falls back to joining-link sharing. WhatsApp shares text/link only; users can download and attach the PNG themselves. Cancellation is quiet, clipboard failure leaves a selectable link, and CORS failures offer Open PNG/link fallbacks. No Capacitor dependencies were added.
- Downloads use the existing PNG with filename `PG-Buddy-{property_code}-QR.png`; Blob URLs are revoked. Printing uses a separate same-origin iframe document with an A4 white layout, PG Buddy/name/code, a 140mm QR, scanning instructions and the joining URL. It waits for the image and excludes dashboard/modal controls. Print frames are removed after printing or a timeout.
- Owner/admin status batching and query cache remain in use. Public QR batches have a 15-second cache and a 100-ID SQL limit; dialogs and token resolution fetch fresh metadata. QR lifecycle changes invalidate relevant single/batch reads. Images load only inside the dialog. No Redis or new infrastructure.

### M23 contract

`supabase/migrations/20261220000000_public_property_qr_read_contract.sql` contains the complete SQL. It adds one read-only SECURITY DEFINER RPC, `get_public_property_qr_metadata_v1(uuid[])`, with a fixed search path, bounded input and explicit grants to anon/authenticated. It returns only property ID/name/code, READY status, image URL, joining URL, generated time and eligibility. The property must be approved, published in both publication fields, verified, unarchived and owned by an active/completed OWNER. Otherwise it is omitted. Internal claim tokens, object keys, private columns and standalone QR tokens are not returned. No tables, columns, RLS policies, write grants, successful tokens or existing function signatures change. Public listing/detail RPCs are unchanged; the frontend composes their results with this narrow QR read contract.

### Manual deployment and configuration

After migration-history reconciliation, apply only M23 through the Supabase SQL editor. These PowerShell commands are provided for the user, not executed:

```powershell
# Copy only M23 for review and manual execution in the SQL editor.
Get-Content -Raw .\supabase\migrations\20261220000000_public_property_qr_read_contract.sql | Set-Clipboard

# Enter the actual canonical HTTPS origin (root only, no hash/query/path).
$pgAppOrigin = Read-Host 'Canonical application HTTPS origin'
supabase secrets set "APP_BASE_URL=$pgAppOrigin" --project-ref qqohknxtrqgaycwlaqia

# Both functions bundle the changed shared QR helper.
supabase functions deploy property-admin-review --project-ref qqohknxtrqgaycwlaqia
supabase functions deploy property-qr-generate --project-ref qqohknxtrqgaycwlaqia
```

No redeploy is required for unchanged permanent-delete/media functions when only Edge secrets change. Set Vercel's `VITE_APP_URL` to `https://pgbuddys.vercel.app` in every deployment environment that generates public links; do not use a per-deployment Vercel URL. Set the Supabase Edge secret `APP_BASE_URL` to the same origin for new property QR generation, and include the stable origin in `PROPERTY_APP_ORIGINS` and relevant R2 CORS rules. In Supabase Auth URL Configuration, set the Site URL to `https://pgbuddys.vercel.app` and allow its callback URLs; retain only required localhost and Capacitor callback origins for development/mobile use. QR actions deliberately use the persisted onboarding URL; existing QR records may therefore need a separately approved compatibility update without changing their tokens. Once the migration is verified, remove retired deployment origins from origin/CORS allowlists. Existing R2 secrets remain `R2_ACCOUNT_ID`, `R2_BUCKET_NAME` (private staging), `R2_APPROVED_BUCKET_NAME=pgbuddy`, `R2_REGION`, `R2_ENDPOINT`, `R2_PUBLIC_BASE_URL`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`, alongside the existing Supabase auth/service secrets. Never expose R2/service credentials through VITE variables.

For Blob downloads and native file sharing, the public R2 image response must allow cross-origin GET from the actual frontend origin. Preserve existing bucket CORS entries and add/retain approved frontend origins with GET/HEAD for public images; configure the public CDN/custom domain consistently and refresh cached headers if needed. No CORS changes were made here. An image may display in `<img>` while fetch is blocked by CORS; the dialog handles that distinction.

Expected counts after manually applying M23: 27 tables, 23 migrations, 7 Edge Functions, 2 R2 buckets; one additional PostgreSQL function relative to the actual M22 count. The previous handoff's arithmetic predicts 126 functions if its post-M20 125 count remains accurate; the hosted total is unverified. No new Edge Function, table, bucket, dependency or infrastructure was introduced.

### Files changed for this completion

1. `supabase/migrations/20261220000000_public_property_qr_read_contract.sql`
2. `supabase/functions/_shared/property-qr.ts`
3. `supabase/functions/property-admin-review/index.ts`
4. `supabase/functions/property-qr-generate/index.ts`
5. `src/features/properties/propertyApi.ts`
6. `src/features/properties/propertyCache.ts`
7. `src/features/properties/PropertyQrDialog.tsx`
8. `src/features/properties/propertyQrSharing.ts`
9. `src/features/properties/OwnerQrOnboarding.tsx`
10. `src/features/properties/OwnerPropertiesPage.tsx`
11. `src/features/properties/OwnerPropertyDetailsPage.tsx`
12. `src/features/properties/AdminPropertiesPage.tsx`
13. `src/features/properties/TenantExplorePage.tsx`
14. `src/features/properties/TenantPgDetailsPage.tsx`
15. `src/pages/owner/TenantOnboardingPage.tsx`
16. `docs/AI_DEVELOPMENT_HANDOFF.md`

### Remaining manual validation

Source review only; runtime behavior has not been tested. Verify M23 eligibility/permissions, normal approval and configuration-failure approval, AAL2 retries for PG-2026-000005, concurrent retries retaining one identity, ready QR immutability, owner isolation, public unavailability on suspension/archive and restoration after republication, R2 CORS, native sharing/cancellation, mobile/desktop PNG downloads, A4 print preview and QR scans. The public route still displays the existing coming-soon experience and does not create membership. Future Capacitor integration needs a native adapter when that app exists. The workspace already contained extensive unrelated changes; a repository-wide `git diff --check` reports pre-existing whitespace issues in unrelated files. A scoped whitespace review of all 16 changed files, including untracked files and allowing Windows CRLF, reported no whitespace errors. No unrelated cleanup was performed.

## Phase 3A — permanent property QR identity (M20 prepared)

The user reports M1–M19 are applied and the M19 permanent-delete flow has been manually verified. That hosted state was not rechecked here. M20 is source-only and has not been executed; no hosted SQL, Edge deployment, R2 operation, automated test, lint, build, browser test, or Docker validation was run.

### Implemented contract

- One new migration: `supabase/migrations/20261217000000_property_qr_code_generation.sql`. It adds QR metadata columns to `properties`, constraints/indexes, two lifecycle/deletion triggers, and seven RPCs. It adds no table and does not modify M1–M19.
- A 32-character token is generated from 16 cryptographically random bytes and allocated once. Failed retries reuse that token and deterministic key. The PNG is written to the approved `pgbuddy` bucket at `properties/{property_uuid}/qr/{token}.png`; it is 1024×1024, black modules on white, has a four-module quiet zone and error correction Q, and uses immutable cache metadata.
- The canonical HTTPS onboarding URL is persisted at initial reservation and embedded in the PNG. The owner/admin dialog reads that exact stored URL for copy/share; later changes to `APP_BASE_URL` cannot silently change an existing QR. QR identity has no validity expiry, rotation, renewal or subscription coupling. Only the internal generation claim expires.
- `property-admin-review` invokes QR generation after the publication transaction succeeds, including an idempotent already-published approval. QR failure is logged and does not undo approval. `property-qr-generate` provides an active AAL2 Super Admin retry/generate action for already-published eligible properties.
- Owners and Super Admins receive status in a single bounded batch RPC for each already-paginated page. Full image/link metadata is fetched only when the QR dialog opens. The dialog supports preview, download, print, copy, and share. Owners can view but cannot trigger generation.
- `/join-pg/:token` is a public, narrowly resolved “coming soon” page. It exposes only property name/code/city/locality while a QR is ready, verified, approved, published and not archived. It does not create joining requests or tenant accounts. The existing `/join/:propertyId` demo route is unchanged.
- M19's photo manifest remains untouched. Permanent deletion obtains the exact QR token/key from `admin_get_property_qr_deletion_entry_v1`, validates the property-owned approved-bucket key, removes it idempotently with the photo objects, then uses the existing M19 finalizer. Failed cleanup remains retryable.
- Active/stale QR claims block archive/deletion-job creation through the upload deadline plus a recovery grace period. A service-only upload-authorization RPC rechecks the token, lease, active owner, eligibility and deletion jobs immediately before R2 upload. The R2 PUT is aborted after 30 seconds; completion also checks claim token/expiry and deletion state. Expired claims can be retried with the same token/key; archived/deleting properties cannot complete or restart generation.

### Migration/deployment handoff (not executed)

Set `APP_BASE_URL` in Edge Function secrets to the canonical HTTPS origin (root path only). It is used once to create the absolute hash-router URL, which M20 persists and the UI later reads verbatim. The existing R2 configuration must still point to separate private staging and approved `pgbuddy` buckets.

After review, apply M20 manually, configure the two matching URL values, deploy all affected Edge Functions, and then publish the frontend:

```powershell
Get-Content -Raw .\supabase\migrations\20261217000000_property_qr_code_generation.sql | Set-Clipboard
supabase functions deploy property-admin-review --project-ref qqohknxtrqgaycwlaqia
supabase functions deploy property-qr-generate --project-ref qqohknxtrqgaycwlaqia
supabase functions deploy property-admin-permanent-delete --project-ref qqohknxtrqgaycwlaqia
```

Configure `APP_BASE_URL` through the Supabase secrets UI/CLI before deploying. Existing eligible properties receive QR codes on a subsequent successful approval/publication call; an active AAL2 Admin can use the QR dialog's Generate/Retry action for an already-published eligible property. No backfill loop or bulk R2 write is included.

M20 adds eight RPCs: `service_reserve_property_qr_generation_v1`, `service_begin_property_qr_upload_v1`, `service_complete_property_qr_generation_v1`, `service_fail_property_qr_generation_v1`, `get_property_qr_status_v1`, `get_property_qr_metadata_v1`, `resolve_public_property_qr_v1`, and `admin_get_property_qr_deletion_entry_v1`. Two trigger functions protect property QR metadata and deletion-job creation. Based on the documented user-reported post-M19 count of 27 public tables and 115 public functions, M20 is expected to leave the table count at 27 and add ten SQL functions, for an expected 125 functions. This is arithmetic from prior reported counts, not a hosted inspection.

### Files changed

`supabase/migrations/20261217000000_property_qr_code_generation.sql`; `supabase/functions/_shared/property-qr.ts`; `supabase/functions/_shared/r2.ts`; `supabase/functions/property-admin-review/index.ts`; `supabase/functions/property-qr-generate/index.ts`; `supabase/functions/property-admin-permanent-delete/index.ts`; `supabase/config.toml`; `src/features/properties/propertyApi.ts`; `src/features/properties/PropertyQrDialog.tsx`; `src/features/properties/AdminPropertiesPage.tsx`; `src/features/properties/OwnerPropertyDetailsPage.tsx`; `src/pages/public/PropertyQrLandingPage.tsx`; `src/App.tsx`; `.env.example`; this handoff and `docs/IMPLEMENTATION_STATUS.md`.

### Remaining validation

The user requested implementation without automated test/lint/build/browser/Docker work; none was run. M20 SQL has not been applied or independently executed/linted. The Deno QR encoder/import, PNG rendering, R2 write/read, frontend rendering/download/print/share, migration permissions and lock interactions require staging/manual validation after approval. No hosted SQL, deployment, secrets update, or R2 request was made.

## Current correction: M19 property deletion and admin dialogs

User-reported hosted state: M1–M18 applied, 27 public tables (all with RLS), 115 public functions. This supersedes older snapshots below and was not independently checked. M1–M18 were not edited or rerun. No hosted SQL, deployment, production data changes or R2 deletion occurred.

### Findings and evidence limits

- The reported 409 message comes from M18's SQL manifest validator. It requires JSON photo IDs, handles only selected camelCase/snake_case fields, and accepts only final/upload jpg/png/webp paths. The exact offending hosted row was not supplied, so the exact cause for that property remains unverified. Do not present compatibility cases as observed hosted data.
- Current upload code generates `properties/{propertyId}/final/{photoId}.{jpg|png|webp}` and `properties/{propertyId}/uploads/{photoId}/{uploadUuid}.{extension}`. Publication copies final keys into the configured approved bucket. M19 resolves absent historical JSON IDs only through unique exact stored photo/revision keys, validates explicit IDs against property ownership, includes historical publication/revision media, and rejects malformed entries. Flat property/photo paths and jpeg are supported only with exact authoritative stored relationships; they are not claimed as observed legacy formats. Edge validation uses the same key envelope and configured buckets only, deduplicated by actual bucket/key.
- Approved deletion had a confirmed workflow gap: M18 requires archive before prepare but supplies no admin archive operation. This would produce a structured 409, not establish the separate browser “Failed to send” cause. That transport failure still requires OPTIONS/POST responses, deployed version/startup logs, exact allowed origin, gateway JWT and environment evidence. Authentication, MFA, RLS and gateway JWT checks remain enabled.
- Two further confirmed finalizer defects were corrected: M18 deletes revisions before photos referencing them, and deletes append-only history without an authorized exception. M19 corrects the dependency order and allows history removal only inside the service-role finalizer transaction for its persistent job.

### Behavior and protection

The deletion Edge Function checks authenticated active AAL2 Super Admin access and request/configuration, commits `admin_archive_property_v1`, prepares the durable deletion job, validates the entire manifest, removes exact owned keys, then calls the service-only finalizer. There is no prefix or bucket-wide deletion. Missing objects are idempotent. Later failure leaves the property archived and its manifest/job retryable. Completed requests return success without another purge. The finalizer rechecks admin access/dependencies. Unknown dependencies on the child graph, cross-property references and protected tenant/financial records fail closed. Active signed uploads, cleanup, finalization and publication block purge; child updates lock the parent against archive/prepare races. No database deletion occurs after a media failure.

Owner Delete remains the existing archive-only confirmation/RPC, retaining database records, verified photos, revisions and history. Existing owner/public readers hide archived properties; the paginated admin list still includes one row per property, all statuses. Registration, authentication and food null/false behavior were not changed.

Frontend deletion refreshes an expired session once, passes the access token, preserves structured errors and distinguishes offline, unreachable and unavailable-service failures. It never automatically retries permanent deletion. Targeted property lists, public facets and affected details are invalidated. A failed archive-first request refetches actual list state without optimistically removing the property.

### Admin dialogs

Property details/location/verification, revision comparison, photo preview, review/history sections and approval, under-review, rejection, correction, suspension, archive and deletion actions have consistent layouts. Existing ModalSheet lacked focus trapping; a property-scoped native dialog supplies modal/inert behavior plus explicit Tab wrapping, Escape and focus restoration without changing unrelated pages or adding dependencies. Headers/footers stay visible; long bodies scroll; mobile buttons stack; text wraps; dark mode and 44px controls are supported.

Deletion requires a 10–2000-character reason and exact unprefilled property code, prevents duplicate submissions/closing while busy, and retains inputs on failure. Loading is indeterminate, since no backend progress stream exists. All statuses expose deletion with server-authorized archive-first handling. Details remain lazy; draft-only rows explicitly show the available summary when no submitted revision exists. Comparison shows changed before/after values; photos have keyboard-operable previews.

### Migration and deployment (prepared only)

Single M19: `supabase/migrations/20261216000000_fix_property_permanent_delete_media_manifest.sql`.

Added functions: `_property_delete_media_manifest(uuid)`, `admin_archive_property_v1(uuid,text)`, `_guard_property_permanent_delete()`. Replaced: `admin_prepare_property_permanent_delete_v1`, `service_complete_property_permanent_delete_v1`, `_property_permanent_delete_blocker`, `_guard_property_dependency_insert`, `_guard_property_dependency_update`, `prevent_property_history_mutation`. One BEFORE DELETE guard trigger added on properties. No tables, columns or RLS policies changed. `owner_archive_property` and `admin_list_property_revisions_v2` remain unchanged.

Targeted read-only diagnostic: `supabase/manual/diagnose_property_delete_manifest.sql`. Replace its zero UUID with the failed property's ID and run manually. Return those rows to identify the actual hosted 409 cause; do not repair data speculatively.

After migration-history reconciliation and explicit staging approval, apply only M19, deploy the deletion function, then the frontend. Commands from the project root, provided but not executed:

```powershell
Get-Content -Raw .\supabase\migrations\20261216000000_fix_property_permanent_delete_media_manifest.sql | Set-Clipboard
supabase functions deploy property-admin-permanent-delete --project-ref qqohknxtrqgaycwlaqia
```

Confirm `PROPERTY_APP_ORIGINS` contains the exact frontend origin, the existing Supabase auth/service environment is present, and private `pgbuddy-staging` and approved `pgbuddy` are distinct. Only the deletion Edge Function needs redeployment for this correction. Its explicit `verify_jwt=true` retains gateway checks. No secrets were inspected/changed.

### Validation and remaining checks

- Focused tsx tests: 14 passed. Actual Edge handler bundled with mocked Auth/RPC/R2 covered unauthorized/expired/MFA paths, CORS preflight/disallowed origin, body validation, protected-dependency response, invalid/foreign object keys, partial cleanup, retry and success ordering. Unit tests cover deduplication, missing objects, cache matching and existing revision/publication behavior. First sandboxed invocation failed on Windows user-account lookup; authorized local retry passed.
- `npm run lint`: passed once. `npm run build`: passed once, with existing 532.17 kB main-chunk advisory. These ran before the small Tab-wrapping adjustment and browser-fixture additions; the final dialog source was then exercised by the browser suite. They were not repeatedly rerun.
- Offline browser tests passed 320, 375, 390, 430, 768, 1024 and 1440px in light/dark themes (14 combinations), plus all action dialogs. Checked viewport/footer containment, long content, comparison/photo previews, exact confirmation, inline failure/input retention, Tab containment and Escape. An initial Tab escape was fixed and the focused browser suite passed. Results: `docs/property-dialog-validation.json`; inspected screenshot: `docs/property-delete-dialog-mobile.png`. External requests were blocked; fixtures used no hosted credentials.
- `git diff --check` reports pre-existing whitespace in unrelated worktree files. No unrelated cleanup performed; touched-file whitespace was checked separately.
- PostgreSQL/psql and Deno were unavailable. M19 is source-reviewed, NOT executed or SQL-linted. Mocked Edge tests do not prove deployed gateway, Deno imports/startup, live CORS/Auth or real R2 behavior. No Docker setup or load tests.
- Staging acceptance still required: owner draft/approved archive retention/public hiding; owner/anon/AAL1 denial; admin all-status deletion with zero/current/historical photos; protected financial/tenant/cross-property records; active operations; invalid manifest with no purge; partial cleanup/finalizer/lost-response retries; archived edit/republish denial; actual SQL FK/trigger behavior and bucket configuration. Cross-browser visibility continues to depend on existing cache refresh behavior; no realtime infrastructure was added.

### Changed files

- `src/features/properties/`: AdminPropertiesPage.tsx, PropertyDialog.tsx, PropertyActionDialog.tsx, propertyApi.ts, propertyCache.ts, propertyDeletionErrors.ts.
- M19 above; `supabase/manual/diagnose_property_delete_manifest.sql`; `supabase/config.toml`.
- `supabase/functions/property-admin-permanent-delete/index.ts`; `_shared/property-deletion.ts`; `_shared/http.ts`.
- `tests/property-deletion.test.ts`, `tests/property-deletion-edge.test.mjs`, `tests/fixtures/property-dialogs.html`, `property-dialogs.tsx`, `property-dialog-api.ts`; `scripts/test-property-dialogs.mjs`.
- Both development documents; `docs/property-dialog-validation.json`; `docs/property-delete-dialog-mobile.png`.

## Earlier notes (superseded wherever they conflict with M19 above)


> **Current safety status:** Hosted counts and migration execution are user-reported and were not independently rechecked here. No hosted SQL, Edge Function, R2, or destructive cleanup action was performed in this continuation. Migration history remains unreconciled; do not rerun migrations or infer readiness for destructive cleanup. Manual application testing remains pending with the user.

## Latest focused update — owner archive and admin deletion

- The user confirmed that M1–M17, and only M1–M17, have been executed in hosted Supabase. None of the three M18/M19 candidates had been executed. They authorized a single M18 named `20261215000000_property_archive_and_admin_delete.sql`; no hosted execution or deployment was performed.
- The final M18 consolidates owner soft-archive, the Super Admin list RPC, and guarded permanent deletion. The admin list supports all property statuses including archived and draft-only records, retains the existing ten-argument RPC signature, validates bounded pagination, and requires an active AAL2 Super Admin.
- The list 400 root cause in source is the empty request-type filter: frontend argument names/signature match M15, but `''` fails RPC validation (`22023`). The shared browser was signed out, so no authenticated runtime error payload was captured. Empty filters now become `null`; cached RPC retries remain disabled.
- Owner archive is transactionally locked and hides the property using `deleted_at`, `NOT_LISTED`, and `NOT_PUBLISHED`; it retains database records, photos, revisions, and history. Frontend cache invalidation refreshes property data.
- Permanent deletion is an authenticated Super Admin Edge Function flow: prepare a persistent deletion job, validate dependencies, clean staging and approved R2 objects idempotently, then call a service-role-only completion RPC. The database fails closed on unknown dependent records. The job record preserves the deletion reason, requester, property code, and media manifest.
- Duplicate candidates were backed up in `supabase/manual/property-archive-migration-backups/` and removed from the migration directory. The old M15 detail RPC already loads archived revisions without a `deleted_at` filter, so the redundant candidate detail implementation was not substituted.
- The initial lint and production-build runs both failed on extra trailing JSX closers in `AdminPropertiesPage.tsx`; those closers were removed. The commands were not rerun because this task requested one run each. Final TypeScript/build status is therefore unverified.
- Apply `supabase/migrations/20261215000000_property_archive_and_admin_delete.sql` manually, then deploy the Edge Function from the repository root with `supabase functions deploy property-admin-permanent-delete --project-ref qqohknxtrqgaycwlaqia`. Neither action was performed here.

## Current workstream

The existing property foundation is retained. The user reports that M16 and M17 were successfully executed in hosted Supabase and that the updated database contains 26 tables. This execution was not independently verified in this continuation:

- M16, `20261213000000_fix_draft_v5_boolean_normalization.sql`, preserves JSON boolean values, handles explicit null/false/omission through the legacy validation chain, and distinguishes unconfigured food from configured `false`.
- M17, `20261214000000_property_module_contracts_and_owner_pagination.sql`, adds bounded owner summaries and independent Property Settings, Food, Rules, and Facilities read/save contracts. Approved saves lock the property, check the expected revision pointer, update only the requested section, and retain revision/photo-publication behavior.
- Public listing/detail food data is read from the approved snapshot. `food = null` means unconfigured; an object with `foodAvailable = false` is explicitly configured unavailable.
- Owner summaries are fetched in bounded pages (20 requested, 50 maximum); modules are loaded as needed. No automatic fan-out across all property pages is used.
- M16 revokes client access to security-definer food/rules payload helpers. M17 revokes legacy write/approval functions and public listing/detail v1–v3; v4 remains the public read contract. Neither migration drops tables or columns.
- User-supplied hosted inspection facts: 26 public tables, all with RLS enabled, 100 functions; M5–M15 were manually executed and all five property Edge Functions deployed successfully. The user later confirmed M16 and M17 execution and a 26-table database. These are not fresh independent checks.
- No hosted SQL, function deployment, R2 operation, or destructive cleanup was performed in this continuation.

## Owner property management UI follow-up

- My Properties now searches owner property summaries by name, city and locality, filters by approval status with counts, and keeps management actions off the property cards.
- Property Details now provides an image carousel, read-only property information, approval feedback, View/Edit/Archive entry points, and approval-locked management cards.
- The Edit Property hub exposes Basic Information, Location, Photos, Facilities, Food & Mess, PG Rules, and nearby-facility settings. Approved-property modules save independently; section patches are not sent through the full-snapshot draft RPC.
- New Add PG registration presents three visible steps (basic details, location, photos). Form fields are recovered from owner-scoped localStorage; files must be reselected after a reload. No server draft or photo upload is started before final Submit, which creates/reuses the draft, uploads and confirms queued photos, then submits for approval.
- Initial Add PG contains only basic details, location, and photos. Fields use owner-scoped localStorage; queued photos remain React state and must be reselected after reload. There is no continuous server autosave or early upload. Existing minimum photo requirement and seven-photo maximum are retained.
- At final Submit, the existing draft/media flow creates or reuses the internal server draft, uploads and confirms queued photos, and submits for approval. Failed-submission recovery remains server-backed.
- M16 (`20261213000000_fix_draft_v5_boolean_normalization.sql`) and M17 (`20261214000000_property_module_contracts_and_owner_pagination.sql`) are reported executed by the user. Do not rerun them. Local SQL execution remains unvalidated.
- A source-level property database cleanup audit is in `PROPERTY_DATABASE_CLEANUP_AUDIT.md`; no destructive schema changes are authorized by that audit.
- Edit remains backed by the existing owner draft/revision workflow. Delete/Archive uses the existing draft deletion and `owner_archive_property` APIs; approved media is not directly removed.
- Previous `npm run lint`, production build, and 17 focused property tests passed; the current continuation's TypeScript/build results are recorded below after execution. Docker was installed, but `supabase start` could not pull PostgREST `v17.1`, so local PostgreSQL and SQL lint did not run. Authenticated owner behavior, RLS, R2 and staging were not validated.

## Previous migration reconciliation snapshot (not revalidated in this task)

The following inventory was recorded during an earlier inspection. It is retained as historical evidence only; current hosted schema, migration history, Edge Function versions, and data counts were not checked for this work.

### State recorded in the superseded previous inspection

Project ref: qqohknxtrqgaycwlaqia
Tables: 16 public tables present.
Functions: 45 public functions present.
Edge Functions: 5 active, all version 6.
Local migrations: 15 files.
Remote migrations recorded: 0 (supabase_migrations schema absent).

### Migration status recorded at that time only — do not use for current decisions

| # | File | Status | Evidence |
|---|------|--------|----------|
| M1 | 20261211000000_phase1_authentication | FULLY APPLIED | All 7 auth tables present; complete_registration and update_profile RPCs exist on hosted |
| M2 | 20261211160000_phase2_property_registration | FULLY APPLIED | All 8 property tables present; 15+ property RPCs exist; guard block prevents re-run |
| M3 | 20261211170000_owner_property_draft_autosave | FULLY APPLIED | properties columns nullable (property_name, category, contact_name, primary_mobile); owner_find_property_draft RPC exists |
| M4 | 20261211180000_property_photo_capacity_and_idempotency | FULLY APPLIED | property_photos has replaces_photo_id, upload_object_key, finalization_claim_token, cleanup_claim_token, cleanup_attempts; all v2 photo service RPCs exist |
| M5 | 20261211190000_property_food_menus_and_rules | UNAPPLIED | property_food_menus and property_rules tables absent; owner_save_property_draft_v2 and submit_property_for_approval_v2 RPCs absent |
| M6 | 20261211200000_property_media_weighted_read_rate_limit | UNAPPLIED | consume_property_media_rate_limit_v2 absent from hosted RPCs |
| M7 | 20261211210000_property_foundation_corrections | UNAPPLIED | Depends on M5; property_food_menus absent |
| M8 | 20261212103000_property_basic_nearby_facilities | UNAPPLIED | nearby_facilities_master and property_nearby_facilities tables absent |
| M9 | 20261212120000_property_amenity_settings | UNAPPLIED | property_amenity_settings table absent |
| M10 | 20261212130000_property_food_timing_rules | UNAPPLIED | property_service_timings and property_custom_rules tables absent |
| M11 | 20261212140000_property_revision_workflow | UNAPPLIED | property_revisions table absent; approved_revision_id column absent from properties |
| M12 | 20261212150000_property_revision_admin_public_rpcs | UNAPPLIED | Depends on M11 |
| M13 | 20261212160000_property_revision_publication | UNAPPLIED | property_revision_photos and property_revision_publications tables absent |
| M14 | 20261212161000_property_revision_media_rpc | UNAPPLIED | service_reserve_property_photo_v3 absent |
| M15 | 20261212162000_property_revision_deployment_corrections | UNAPPLIED | Depends on M13 and M14 |

The table above is historical only. M5–M15 were subsequently reported as manually executed. Do not repair migration history or re-run migration files until a fresh, approved staging reconciliation determines the actual state.

### Historical weighted rate-limit verification (superseded)

consume_property_media_rate_limit_v2 is absent from hosted. Function name existence alone was not used as evidence — the hosted RPC list was checked directly. M6 is unapplied. The property-media-read-url Edge Function calls this function with a cost argument equal to the number of photo IDs requested. This call will fail until M6 and M7 are applied.

### NOT NULL profile fields

profiles.full_name and profiles.mobile_number are NOT NULL. M1 backfills existing rows before setting NOT NULL, so existing users are safe. complete_registration always requires both fields. No blocker for existing users.

### Historical Edge Function RPC contract gaps (superseded)

All five deployed Edge Functions (version 6) call RPCs that do not yet exist on hosted:

- property-media-upload-url calls service_reserve_property_photo_v3 (requires M14+M15)
- property-media-confirm calls service_confirm_property_photo_v3 and service_begin_property_photo_finalization_v3 (requires M14+M15)
- property-media-delete calls service_delete_property_photo_v3 (requires M14+M15)
- property-admin-review calls service_begin_property_revision_publication and service_complete_property_revision_publication (requires M13+M15)
- property-media-read-url calls consume_property_media_rate_limit_v2 with cost parameter (requires M6+M7)

The v2 photo RPCs from M4 still exist on hosted, so the old upload/confirm/delete path works if called directly. Revision-aware and weighted-rate-limit operations are broken until migrations are applied.

## Current blockers and deployment status

- M5–M15 were reported manually executed, but hosted migration history remains unreconciled. The earlier 16-table/45-function inventory and its claim that M5–M15 were absent are superseded; do not use them to repair history or reapply migrations.
- M16 and M17 execution is user-reported; do not rerun. Migration history remains unreconciled. Neither hosted SQL nor Edge Function deployment was performed in this continuation.
- Docker is installed, but local Supabase failed to start because the configured image registries did not provide PostgREST `v17.1`; local PostgreSQL and SQL lint therefore remain blocked.
- Fresh/incremental SQL, RLS, authorization, failed-submission recovery, independent module saves, explicit-false/unconfigured food, approved revision preservation, R2 publication, and authenticated browser tests remain unverified.
- Source-level cleanup only: retain all candidate schema objects; no staging counts, mappings, conflict reports, or dependency checks were run.

## Validation results

- `npm run lint` (TypeScript): passed in this continuation.
- Focused property tests: 17 passed across seven selected test files in prior work; not rerun in this continuation.
- `npm run build`: passed in this continuation; Vite reports the existing 531.99 kB main-chunk advisory.
- `git diff --check`: reports trailing whitespace in pre-existing worktree edits to `src/data/demoData.ts` and `src/data/onboardingDemoData.ts`; neither file was changed in this continuation.
- `supabase start`: attempted, blocked by the PostgREST image resolution failure.
- `supabase db lint --local --schema public`: attempted, blocked because local PostgreSQL did not start.
- No hosted SQL, deployment, R2, staging or load-test validation was performed.

## Safe future rollout sequence

1. Obtain fresh staging approval, backup, and read-only reconciliation of actual migration history, schema, grants, RLS and Edge Function RPC compatibility. Do not assume missing migrations from the ledger alone.
2. Resolve local Docker image availability; validate a fresh install and incremental upgrade with legacy fixtures, SQL lint, role/RLS tests, snapshot semantics, idempotency, photo verification and publication.
3. Do not rerun M16 or M17 based on the user's execution confirmation. Any future hosted SQL requires fresh reconciliation, staging approval, and an explicitly reviewed change.
4. Run owner/admin authorization, revision-conflict, module-isolation, local-first submission/recovery, configured-false/unconfigured food, approved public snapshot, and R2 publication tests in staging.
5. Roll out the frontend only after compatible database contracts pass. Deploy Edge Functions only if fresh staging verification shows their current versions need updates; coordinate media and approval changes.
6. Keep destructive cleanup separate. Require counts, complete mappings, dependencies and explicit approval; do not use `DROP CASCADE`.

M16/M17 should be reversed only through a reviewed corrective migration or verified restore plan. No hosted action is authorized by this handoff.

## Phase 5 source implementation: owner rent management

The authenticated owner finance route now uses live Supabase billing contracts. The unauthenticated demo ledger remains available only for the existing local demo path.

New source migrations:

- `20261226000000_rent_billing_foundation.sql` (M29): property settings, tenant billing agreements, rent invoices, billing events, owner authorization, invoice generation and calendar/proration helpers.
- `20261227000000_rent_payment_ledger.sql` (M30): payment ledger, allocations, receipt sequence, idempotent payment recording, reversal, payment history, receipt and summary/card RPCs.
- `20261228000000_rent_payment_private_media.sql` (M31): private payment proof media, owner-scoped service RPCs, verified-proof guard/link triggers and cleanup lease.

The migrations add seven public tables: `property_billing_settings`, `tenant_billing_agreements`, `tenant_rent_invoices`, `tenant_billing_events`, `tenant_rent_payments`, `tenant_payment_allocations`, and `tenant_payment_media`. The expected table count is 44 if the user-reported 37-table baseline is accurate; this arithmetic is not a hosted inspection.

Billing behavior:

- DAILY creates one stay-period invoice.
- MONTHLY_JOINING_DATE preserves the original anchor day, including short-month and leap-year boundaries.
- MONTHLY_FIXED_DATE creates an initial partial period where required and recurring full periods.
- STANDARD_30 uses rent × days / 30. ACTUAL_CALENDAR sums each calendar-month segment and rounds the final amount.
- Grace periods are separate from the original due date. IST business dates are used for deadline/status calculations.
- Existing stays require explicit agreement initialization; historical unpaid debt is not fabricated.

Payment behavior:

- `rent_record_payment_v1` validates owner/stay/invoice ownership, locks invoices, allocates oldest selected invoices first, uses a client idempotency key, and creates a unique receipt number atomically.
- `rent_reverse_payment_v1` preserves the original payment and receipt, marks the transaction reversed, restores balances through allocation exclusion, and records an audit event.
- Payment proof upload is optional. Only verified private media can be attached.

Private R2 configuration:

- Bucket: `pgbuddy-payment-private`
- Secrets: `R2_PAYMENT_BUCKET_NAME`, `R2_PAYMENT_ACCESS_KEY_ID`, `R2_PAYMENT_SECRET_ACCESS_KEY`
- Shared: `R2_ENDPOINT`, `R2_REGION`
- The payment credentials and bucket are isolated from property and tenant media credentials/buckets.
- Preserve localhost 3000, 127.0.0.1 3000, and existing authorized mobile origins; use `https://pgbuddys.vercel.app` as the production origin in relevant bucket CORS rules. Allowed methods: GET, PUT, HEAD. Expose ETag and set max age 3600.

New Edge Functions:

- `payment-media-upload-url`
- `payment-media-confirm`
- `payment-media-read-url`
- `payment-media-cleanup`

Deployment sequence after fresh migration-history reconciliation and explicit staging approval:

1. Apply M29, M30, M31 in filename order.
2. Configure the dedicated payment R2 bucket/CORS and payment secrets.
3. Deploy the four payment media Edge Functions.
4. Publish the frontend.
5. Initialize billing agreements for existing active stays through the owner UI, then run the catch-up invoice RPC.

Scheduler: use a daily IST-suitable `pg_cron` invocation of `rent_generate_due_invoices_v1` only after confirming pg_cron availability. The owner catch-up action remains available and is idempotent.

No hosted SQL, R2 resource creation, secret update, Edge deployment or browser validation was performed. SQL source, RPC signatures, route imports and frontend RPC argument names require staged/manual verification.

## Phase 5 targeted corrections (source only)

M29, M30 and M31 remain the only Phase 5 migrations and were corrected directly.

- M29: default settings now use snake_case fields; agreement commencement is explicit; fixed-date initial proration is generated from joining/effective date to the first fixed anchor; joining-date anchors preserve 31st-day restoration; invoice type uses contractual full-cycle boundaries; daily invoices use grace and concurrency-safe conflicts; generation validates IST dates, bounds agreements and periods, resumes at existing period ends, and exposes owner/service wrappers.
- M30: invoice reporting uses `original_due_date` with exclusive period ends; cards expose room/bed, prior arrears, payment progress, deadline urgency, and due/deadline day counts; payment preview/record enforce partial-payment settings and valid stay-scoped invoice selections; recording/reversal acquire stay-level locks; idempotency payload invoice IDs are normalized; history filtering/counts and receipt payloads are explicit.
- M31: the dedicated payment bucket is required; reservations match original metadata and handle concurrent requests; finalization has null-safe leases and safe in-progress responses; media/payment foreign keys and verified-status attachment guards are present; cleanup uses exact keys, bounded leases, failed/expired/finalization/verified-unlinked handling, and staging cleanup after verification.

Frontend:

- Rent cards render separate payment progress and deadline urgency.
- Existing-stay setup asks for a confirmed commencement date and shows a first-invoice preview before initialization.
- Collect Rent shows bill period, paid amount, prior arrears, allocation preview and remaining balance.
- Payment submission reuses one idempotency key and a successfully uploaded proof media ID on retry.
- Tenant details include a bounded tenant-specific payment history.
- Manual and QR approval paths initialize billing after allocation without turning allocation failure into a billing failure.

No hosted SQL, deployment, R2 resource change, secret update, tests, lint, build, TypeScript compilation, Docker or browser automation was performed.

## Phase 5 final targeted SQL corrections (source only)

- M29 now uses a cursor (`p_after_stay_id`) and filters only agreements requiring generation. The RPC returns `lastStayId`, `hasMore`, `generated`, and `skipped`; frontend generation follows the cursor until complete. Daily existing invoices and up-to-date monthly agreements do not consume generated-invoice capacity.
- M29 shared first-period calculation now resolves a joining-date anchor on or after the confirmed commencement date. A 10 January commencement with a 22nd anchor generates 10–22 January prorated, then 22 January–22 February full. 29th/30th/31st anchors remain original and clamp through existing calendar helpers.
- M29 preview and generation share `_rent_first_invoice_period`, validate commencement/checkouts, and no longer allow future `p_through_date`.
- M30 cards aggregate every invoice in the reporting period and all prior unpaid invoices. They expose current rent/payments/outstanding, prior arrears, total collectible and overdue outstanding, unpaid invoice IDs, oldest unpaid deadline and maximum overdue days. Collect Rent passes every applicable unpaid invoice ID.
- M30 receipt numbering uses the complete sequence value without truncation.
- M31 stores an explicit `request_key` UUID, uses MIME-independent object keys, and compares creator/bucket/filename/MIME/size/hash on retries. A profile-row lock serializes per-owner pending-upload limits, including active finalization.
- M31 payment attachment locks the media row, verifies creator/owner authorization and status/property/stay, and retains the conditional link and foreign key.
- M31 staging cleanup persists `staging_deleted_at`, requires upload expiry plus a 30-second safety margin, prevents repeated staging deletion and blocks full cleanup from racing an active staging lease. Full cleanup retry marks media FAILED instead of restoring usable status.
- M31 exposes a bounded service-only cleanup discovery RPC for expired pending/finalization, failed, abandoned verified and interrupted deletion records.

Automatic payment-media cleanup execution is not enabled. Discovery is service-only and
bounded, but cleanup execution still requires an authorized owner through the existing
owner-authorized cleanup contract. Unattended service cleanup remains deferred to a
future scheduler configuration.

## Phase 5 M32 rent collection enhancement

M32 is additive: `supabase/migrations/20261229000000_rent_collection_tenant_details.sql`.
It does not modify M29-M31 or create tables.

Added owner-authorized RPCs:

- `rent_collection_cards_v2`
- `rent_collection_summary_v2`
- `rent_tenant_details_v1`
- `rent_tenant_invoice_history_v1`
- `rent_tenant_payment_history_v1`

The card contract starts from `tenant_stays`, preserves manual tenants without
`user_id`, uses current bed assignments and verified tenant photo media IDs, and
returns current-period, arrears, overdue, countdown and payment/deadline states.
The details and history RPCs validate property/stay ownership and expose only
owner-permitted financial and stay records.

No hosted SQL, deployment or R2 operation was performed. M32 requires fresh
staging SQL validation before deployment.
