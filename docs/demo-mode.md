# PGBuddy Demo Mode

This is an isolated frontend demonstration for tenant and owner roles. It does not create a Supabase identity, write production records, or grant access through production route guards.

**Coverage qualification:** every current tenant and owner route declared in `src/App.tsx` has a local demo route or a deliberate local alias. Sixty representative tenant/owner route variants were checked in the focused browser suite. This does not establish one-for-one UI or workflow parity: dashboards reuse current production markup/styles, while most other pages use independent local wrappers. See the limitations section before presenting the demo as a production replacement.

## Enable or disable

Set this in `.env.local`, then restart Vite:

```dotenv
VITE_ENABLE_DEMO_MODE=true
```

The flag defaults to disabled. `.env.example` documents `false`. A missing value, empty value, or anything except the exact string `true` disables entry buttons and direct route access. Vite embeds environment flags at build time: changing a deployed installation requires rebuilding its frontend. Existing open documents do not receive environment changes remotely.

At `/#/auth`, select **Tenant Demo** or **PG Owner Demo**. Direct entry URLs are:

* `/#/demo/tenant/dashboard`
* `/#/demo/owner/dashboard`

Exit Demo returns to `/#/auth`. The existing authentication implementation determines the real user's subsequent landing page. Demo entry, exit and reset never clear or overwrite real authentication storage.

## Architecture and isolation

`src/main.tsx` loads the lightweight `DemoEntry` boundary. It examines the hash before importing either application. Production URLs lazily load `ProductionEntry`, which mounts the original QueryClientProvider and App unchanged. Demo URLs lazily load `DemoRoutes` and the independent DemoProvider. AuthProvider, PGFinderProvider, native notification providers, location providers, production query clients and backend-connected pages are not in the demo import tree.

Crossing between production and demo starts a fresh document. This prevents already-imported authentication refresh timers or realtime listeners from continuing in the demo JavaScript document. Demo navigation itself uses HashRouter. The only native integration in the demo is a scoped Capacitor back-button listener, removed on unmount. It does not request device permissions.

There is no global Supabase mock, fetch replacement or fake authentication token. IDs begin with `demo-`; QR contents use `PGBUDDY-DEMO-ONLY:` and are not production URLs or signed credentials. The demo verifier only recognizes exact locally approved demo visitor IDs. Production guards and verification APIs are unchanged.

Fonts already linked by `index.html` remain external; the app falls back to local fonts offline. Demo images are bundled SVG illustrations. No R2 URLs, location queries, push registration, analytics or payment gateway calls are used. Browser tests block external requests and verify that demo navigation does not attempt production backend imports or requests.

## Persistence and operations

Each role has independent JSON state under `pgbuddy.demo.v1.tenant` or `pgbuddy.demo.v1.owner`. The role comes from the URL. Tenant and owner datasets are intentionally not synchronized; a tenant's sample joining request remains in the tenant demo and does not appear in the separately seeded owner demo. Each role has its own pending applicants for exercising owner approvals. Mutations clone the latest state, apply local validation, check relational/accounting invariants, and persist only after success. Storage corruption or failures fall back to in-memory data; write failures display a warning. Reset requires confirmation and replaces only the current role's state with a fresh relative-date seed.

Payments allocate to existing invoices; partial payments, discounts, edits and reversals update balances. Occupied beds must reference active tenants and cannot be assigned twice. Approvals and transfers allocate beds; checkouts release them. Dashboards and reports derive their totals from records. Historical financial reports cover all recorded cycles; the owner dashboard shows current-cycle rent and current-month expenses.

Uploads are local, size-limited image previews. Object URLs are revoked when the preview changes or closes. File bytes are not uploaded or written to localStorage. Financial text/CSV exports carry **DEMO — NOT A REAL TRANSACTION**. Pass PNGs visibly say **DEMO ONLY — NOT VALID FOR ENTRY**. Downloading or explicitly sharing a pass never calls the production verifier.

## Tenant pages and interactions

All URLs use `/demo/tenant/`:

| Pages | Local behavior |
| --- | --- |
| `dashboard`, `home` | Production-style stay summary, room/sharing/join date, rent and expense cards, customizable quick links, food and notices |
| `explore`, `explore/:propertyId`, `join` | Ten listings; search, category/facility filters, rent sorting, saved PGs, gallery, sharing price, details, contact explanation, local pending applicant and joining request |
| `my-pg`, its rent/history/food/complaints/parcels/notices/checkout/documents/rules tabs | Current stay, roommate and property details; links to local modules |
| `food-menu`, `pg-rules`, `notices`, `documents` | Populated menu, rules, notices and visibly fictional document downloads |
| `rent`, rent payment-history tab | Invoices, statuses, due/final dates, partial/full simulated payment, method selection, receipts |
| `expenses`, overview/history/analytics sections | Expense add/edit/delete, category/date/property filters as applicable, totals, category chart, CSV report |
| `expenses?section=budgets`, `categories`, `recurring` | Budget limits/progress, custom categories, recurring templates and explicit occurrence recording |
| `expenses?tab=shared`, `splits` | Roommate expense records, equal-share calculation, add/edit/delete and local settlement |
| `local`, `local/:id`, `enquiries` | Twelve fictional services, search/category/date filters, details and locally saved service enquiries |
| `events`, `connect`, `events/:id` | Eight future events, filters, details, registration/cancellation and My registrations |
| `complaints`, `maintenance`, detail routes | Create/edit, category, local photo preview, response/status history and eligible cancellation |
| `parcels`, `parcels/:id` | Expected/received/collected/cancelled samples, new request, delivery details, history and expected-request cancellation |
| `visitors`, `visitor-pass`, `visitors/:id`, `visitors/:id/pass` | Request with visit times, details/rejection reasons/history, eligible cancellation, demo QR display/download/share |
| `requests`, `requests/:id`, transfer/conversion request paths, `claim-stay` | Sample joining requests, transfer/conversion details and eligible cancellation; claim-stay uses the local request overview |
| `checkout`, `stay-history` | Local checkout request and current/previous stay display |
| `reviews`, `reviews/:propertyId` | Reviews, new review composer, rating selection, local property rating updates |
| `referrals`, `rewards` | Sample invitation/reward progress and demo invitation export |
| `profile`, `settings`, `language`, `edit-profile`, `account-preferences` | Local profile/business editing, theme/preference controls, service links |
| `notifications`, details | Read/unread/filter state, mark all read and related demo-record links |
| `support`, `more`, `customize-dashboard` | Local support records, searchable categorized production service registry, quick-link preferences |

Tenants cannot mark parcels received/collected or approve/check in visitors. Those transitions require the owner demo role.

## Owner pages and interactions

All URLs use `/demo/owner/`:

| Pages | Local behavior |
| --- | --- |
| `dashboard`, `customize-dashboard` | Production-style property selector, current rent/expenses, occupancy and customizable service links |
| `properties`, `properties?wizard=1` | Property list and local final submission with pending approval; explicit simulated approval |
| `properties/:id`, `/edit`, `/modules/:section` | Property details, local basic/location/description/rent/deposit/food/amenities/timings/rules editing, gallery and demo onboarding QR |
| `floors-beds` and nested property/floor/room paths; `rooms-beds`, `floors`, `vacancies` | Room/bed inventory, floor filter, add room/floor, edit room and bed count, duplicate-room/occupied-bed checks |
| `tenants`, tenant details/documents, `tenant-onboarding`, `/add`, joining details | Search/property/status filters, manual sample onboarding, approve/allocate, reject with reason, same-property transfer/change room, checkout, billing/document links |
| `tenant-transfers`, details; `stay-conversions`, details | Local request transitions; approved transfers assign a selected vacant bed; conversion changes the stay type/rate for subsequent operations |
| `finance`, `rent/tenants/:id` | Property/search/status filtering, invoice details, simulated full/partial collection and discounts |
| `payment-history` | Search/property/method/date filters, receipt display/export, edit and reversal with balance recalculation |
| `finance?tab=deposits`, `deposits` | Collected/pending/partial/refunded/deducted samples, bounded collection/adjustment/refund and history |
| `expenses` and expense sections | Thirty-six seed expenses; CRUD, filters, chart/report, custom categories, budgets, recurring templates |
| `maintenance`, `maintenance?tab=scheduled`, `maintenance?tab=rules`, `rules` | Maintenance assignment/resolution, scheduled completion, rule editing |
| `more?section=complaints`, `food`, `notices`, `staff`, `parcels` | Searchable records, edits and appropriate local transitions; notice/menu/staff/task deletion confirmation |
| `parcels`, details | Received parcel entry, mark received and collected, history |
| `visitors`, `visitor-management`, details | Approve/reject/revoke, demo-only verification, check-in/out and history |
| `tracking`, `tracking-analytics`, `reports` | Derived property occupancy and financial summaries with demo export |
| `reviews`, details | Review browsing and owner responses |
| `location-requests` | Local request review and status changes |
| `more?section=subscription`, `subscription`, `featured` | Explicit simulated plan/promotion purchase, no charges or real entitlements |
| `events`, `explore`, `local`, `referrals` | Shared fictional discovery/community services and local interactions |
| `profile`, `notifications`, `support`, `more` | Local profile/business/preferences, notifications, support and complete service registry |

Unknown demo record IDs show a local not-found message; no production lookup is attempted. Some nested route variants intentionally consolidate into their parent local editor/list rather than duplicating production screens.

## Seed counts per role

Both roles start with separate copies of the same fictional housing/finance model:

| Data | Count |
| --- | ---: |
| PG listings / owner properties | 10 / 3 |
| Rooms / beds | 60 / 120 |
| Active / pending / historical tenants | 96 / 4 / 2 |
| Current / previous invoices | 96 / 24 |
| Payments | 96 |
| Personal expenses / owner business expenses | 24 / 36 |
| Services / events / reviews | 12 / 8 / 10 |
| Parcels / visitors | 5 / 6 |
| Complaints / maintenance / scheduled tasks | 3 / 3 / 3 |
| Notices / staff / menu entries / rule entries | 3 / 4 / 7 / 4 |
| Documents / splits / deposit records | 3 / 3 / 5 |
| Referrals / location requests / transfers / conversions | 3 / 2 / 2 / 2 |
| Checkout / support / joining-request history / notifications | 1 / 2 / 3 / 6 |
| Budgets / recurring templates / custom categories | 2 / 2 / 1 |

Dates are generated relative to seed creation, then preserved with the session. Reset refreshes their dates. Owner summaries initially derive 96 occupied beds, 24 vacancies and 80% occupancy. New local actions change these counts.

## Files created

All runtime implementation is under `src/demo/`:

* Boundary/configuration: `DemoEntry.tsx`, `ProductionEntry.tsx`, `demoConfig.ts`.
* State/routing/layout: `DemoProvider.tsx`, `DemoRoutes.tsx`, `DemoLayout.tsx`, `demoTypes.ts`, `demoStorage.ts`, `demo.css`.
* Reusable local controls: `components.tsx`.
* Fixtures/domain operations: `data/seed.ts`, `services/demoService.ts`.
* Pages: `pages/DashboardPages.tsx`, `pages/ServicesPage.tsx`, `pages/HomePages.tsx`, `pages/PropertiesPage.tsx`, `pages/TenantsPage.tsx`, `pages/FinancePages.tsx`, `pages/ExpensesPage.tsx`, `pages/ExpenseTools.tsx`, `pages/RecordsPage.tsx`.
* Images: `assets/building.svg`, `assets/room.svg`, `assets/dining.svg`, `assets/event.svg`.
* Verification: `tests/demo-mode.test.ts`, `tests/demo-mode.browser.test.mjs`, `tests/tsconfig.demo.json`.
* Documentation: `docs/demo-mode.md`.

Existing files changed for this feature only:

1. `src/main.tsx`: choose the lazy application boundary before loading production providers.
2. `src/pages/public/AuthPage.tsx`: gated demo entry section and lightweight config import.
3. `.env.example`: document the disabled-by-default frontend flag.

The working tree already contained other frontend, Android, Supabase and migration changes when this task started. Those were preserved. This feature does not modify `src/App.tsx`, authentication/authorization logic, existing production pages (apart from login entry), backend files, migrations, R2/Firebase configuration or payment integrations. No package was installed. No deployment, commit, push, APK or AAB was performed.

## Exact removal

1. In `src/main.tsx`, replace the `./demo/DemoEntry` import with `App from './App.tsx'`. Restore imports for `QueryClientProvider` from `@tanstack/react-query` and `queryClient` from `./lib/queryClient`. Wrap `<App />` in `<QueryClientProvider client={queryClient}>` as it was originally.
2. Remove the marked demo import/comment and the `mode === 'login' && DEMO_ENABLED` section from `src/pages/public/AuthPage.tsx`.
3. Delete `src/demo/`, the three demo verification files listed above, and this document.
4. Remove the demo flag/comments from `.env.example` and any environment where enabled.
5. Optionally remove only `pgbuddy.demo.v1.tenant` and `pgbuddy.demo.v1.owner` from browser storage. Do not clear all localStorage or any production session/cache key.

No production route, schema or service needs to be rewritten during removal.

## Verification and limitations

Focused local domain tests cover seed counts, accounting equality, full/partial payment bounds, edits/reversals, duplicate bed prevention, request allocation and occupancy, local enquiries, role-specific transitions, persistence, role separation, malformed storage and storage failure.

The local Chromium test exercises login entry, 60 representative route variants, payment confirmation, refresh, joining request creation, a local service enquiry, owner allocation, parcel permissions, reset, theme switching, mobile/desktop dashboard overflow and navigation offline after initial loading. It also checks production service imports, external backend requests, non-local sockets and device permission calls. These are local browser checks, not hosted tests.

For this continuation, `npx tsc --noEmit -p tests/tsconfig.demo.json`, `npx tsx --tsconfig tests/tsconfig.demo.json tests/demo-mode.test.ts`, and `node tests/demo-mode.browser.test.mjs` passed. The previous session reported six full-lint errors in untouched files and a passing production build; neither full lint nor build was rerun for this continuation. No hosted validation was performed.

Remaining limitations against the original full-parity request:

* Not every production tab, modal, filter, validation rule or nested screen has been reproduced exactly. Several operational modules use a shared local record editor and parent detail views. Property registration is a compact local form, not the full production wizard. The live rent correction/void/grace/settlement engines and complete reporting screens are not replicated.
* Tenant and owner data stores are deliberately independent. Tenant-created joining requests and enquiries persist in the tenant demo only; the owner can exercise approvals against the owner demo's separate sample applicants. This is not a shared multi-user workflow.
* Receipts/documents use visibly marked text/CSV exports rather than the production PDF receipt renderer. Deposit examples cover five tenants, not all 96. Roommate splits use three equal participants; unequal splits and full participant management are not implemented.
* Menus, referrals, support content, stay history, owner contact descriptions and discovery illustrations are prepared samples rather than complete copies of all production content controls. Language preference persists, but demo copy remains English.
* File previews are intentionally transient and do not reappear after closing their forms or refreshing. Profile photo persistence, document uploads and attachment history are not implemented.
* Room transfers are confined to the same property so existing invoice/property associations remain consistent. Advanced floor-wide editing, full transfer/conversion settlement calculations, automatic future invoice generation, comprehensive location-request editing and full promotion campaign management are not implemented.
* Native Android back handling is implemented but not device-tested. Android share/download behavior, an existing signed-in real user crossing the boundary, Play Console builds, visual parity across every page and offline cold starts have not been verified. No service worker/offline installation cache was added.

These limitations mean the requested complete, exact-UI demo acceptance criterion remains open even though the implemented local demo flows are usable and isolated.
