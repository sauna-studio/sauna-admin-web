# Local development

## Stack

Bun 1.4.4, SvelteKit 3 / Svelte 5 Runes, strict TypeScript, Vite, Tailwind CSS v4, shadcn-svelte, Lucide Svelte, Superforms + Zod, openapi-fetch, Vitest, Playwright, ESLint and Prettier. Exact versions and the frozen dependency graph are in package.json and bun.lock. The official adapter-bun builds and runs using Bun.

```sh
export PATH="$PWD/../.tools/bun:$PATH"
bun install --frozen-lockfile
bun run check
bun run lint
bun run test:unit
bun run build
bun run start
```

Open http://localhost:5174. The listener binds only to 127.0.0.1. `bun run dev` starts the dev server; `bun run start` runs the production build. Authentication requires the canonical localhost hostname and port, not its numeric IP alias.

The canonical origin is compiled with Kit `paths.origin` in vite.config.ts. adapter-bun 1.0 does not read adapter-node's runtime `ORIGIN` variable and defaults to HTTPS origin normalization when this option is absent. Keep the BFF's original Host validation. Never disable CSRF or widen trusted origins to bypass an origin mismatch.

## Checks

```sh
bun --bun playwright install chromium
bun run test:e2e
# Optional public UI checks with two WebKit profiles and desktop Firefox
bun --bun playwright install webkit firefox
bun --bun playwright test --config playwright.browsers.config.ts
bun run api:generate
# With the local API/PostgreSQL running, and this Web port free:
bun run build
bun run test:auth
# Public health/version diagnostic only:
bun run api:smoke
```

The normal E2E suite covers the public shell and synthetic unsupported/cancelled/expired authentication states without a live API. The separate auth suite starts the Web server on canonical localhost:5174 and accesses the fixed local API at 127.0.0.1:8080 through the allowlisted same-origin BFF. It uses only a CDP resident/UV virtual authenticator, never real TouchID or a password manager. Local temporary keys were authorized by the user; they must not be used for production or real accounts. Trace/video/screenshots/HAR/storage-state recording and credential/cookie/CSRF/private-key logging are prohibited.

The optional browser configuration runs only `tests/e2e` with the same loopback server and recording settings as the default Chromium checks. Select one profile with `--project=webkit-desktop`, `--project=webkit-mobile`, or `--project=firefox-desktop`. The WebKit profiles exercise Playwright's engine and viewport emulation. Safari, iOS hardware, and platform authenticators need separate validation.

OpenAPI snapshots come from sauna-api/Sources/SaunaAPIContract/openapi.yaml. Regenerate types with api:generate rather than editing generated code. Public health/version diagnostics are server-only and do not gate the public page.

## Scope and review gates

Customers can register and then sign in using a signed assertion; registration alone creates no session. Staff UI denies anonymous enrollment; authenticated users may manage only their own Passkeys. Members of a facility can also use the [equipment stops](#equipment-stops), [product settings](#product-settings), [product prices](#product-prices), [opening days](#opening-days-and-sales-rules), [staff entries](#staff-shifts-and-leave), [messages](#messages-with-customers) and [refund status](#cancellations-and-refunds). Workspace membership checks, other booking management and payment remain unimplemented. Authentication does not unlock those operations. In-memory session metadata is cleared on expiry.

See LOCAL_VALIDATION.md for actual local test evidence, including three successful real-browser repetitions per profile. Mobile Playwright means Chromium viewport emulation, not Safari/iOS validation. Safari MCP is not connected, and real platform authenticators remain unverified. Production deployment and external API authorization have not been performed.

Use branches and PRs. Review results must match the latest commit. Resolve findings, reply to review threads, and request a fresh `@codex review`; merge only after Codex reports no findings, all threads are resolved, and required CI succeeds. Review failures or usage limits are not a clean review.

## Messages with customers

`/messages` shows the conversations about bookings of a facility. The rules are in [ADR-0061](https://github.com/sauna-studio/sauna-docs/blob/main/docs/adr/0061-booking-messages.md) and the [API guide](https://github.com/sauna-studio/sauna-api/blob/main/docs/LOCAL_BOOKING_MESSAGES.md).

- Every member of the facility can read and answer. Customers only see that the facility answered. The page names the colleague, but never the customer.
- The list starts with the conversations that wait for a reply. A booking without messages opens by its ID, so the facility can write first. The ID stays out of the URL.
- A reply carries the last number that the writer had in view when they began. A message that arrived by itself since then keeps waiting, unless the writer confirms that they read it. 返信不要 marks messages that need no answer, such as thanks.
- A reply fixes one random key. After a lost answer the page locks everything else until the same reply is repeated or given up.
- The page looks for new messages once a minute while it is visible. New messages do not replace a notice, a draft or a list with further pages. If the check finds that access ended, the page reads everything again. There are no notifications.
- Unsent replies stay in memory per conversation until the facility or the session changes.

A confirmed booking may already have an accepted cancellation, so the page warns against telling customers to come because of that state. The staff proxy at `/messages/api` forwards only the facility list and these four operations.

## Cancellations and refunds

`/refunds` lists accepted cancellations and what is recorded about their refunds, latest first. The rules are in the [API guide](https://github.com/sauna-studio/sauna-api/blob/main/docs/LOCAL_FACILITY_HTTP.md#返金の状況).

- Every member of the facility can read it. The page cannot cancel, refund or retry anything. Cancelling stays on `/stops`.
- Owners and managers record how they handled a refund by hand. The rules are in [ADR-0062](https://github.com/sauna-studio/sauna-docs/blob/main/docs/adr/0062-refund-resolutions.md). While a record stands, no automatic refund starts, so the page asks to record a payment by another method before making it.
- Seats of a handled refund stay until an owner or manager gives them up in a second step. Nobody can take that back, and the automatic refund never starts afterwards. The rules are in [ADR-0063](https://github.com/sauna-studio/sauna-docs/blob/main/docs/adr/0063-decided-seat-release.md).
- A record names what the person saw. If somebody recorded first or the refund changed, nothing is saved and the list is read again. A problem found later brings the entry back.
- It starts with the cancellations that somebody has to look at: a failed refund, a dispute, contradictory records, or no confirmed refund 24 hours after the acceptance.
- 返金済み means that a success was confirmed at the shown time. A later failure or dispute replaces it only once the API has recorded that change, and nothing looks for such changes yet.
- Every problem warns against refunding twice. The page cannot see a refund that somebody made by hand until it is recorded.
- The list does not refresh by itself and nobody is notified. The API returns no payment identifier, so the person who handles payments has to find the payment in Stripe by its time and amount, and make sure that it belongs to this customer.

The API needs its cancellation connection, otherwise the page reports that it cannot read the list. The staff proxy at `/refunds/api` forwards only the facility list, this read, the record and the decision about seats.

## Staff shifts and leave

`/shifts` shows the work and leave of a facility's staff, one week at a time from a chosen day in Japan. The rules are in [ADR-0060](https://github.com/sauna-studio/sauna-docs/blob/main/docs/adr/0060-staff-shifts.md) and the [API guide](https://github.com/sauna-studio/sauna-api/blob/main/docs/LOCAL_STAFF_SHIFTS.md).

- Everybody in the facility can read the entries. The API leaves out a colleague's leave category, so staff see only 休み. Owners and managers register, change and cancel entries, read their history and set the work names.
- An entry appears on every day that it touches, with a mark where it continues.
- Registration takes two steps and fixes one random key. After a lost reply the page keeps the entry and the key and sends them again only on request.
- A change or cancellation names the revision that was shown. After a lost reply the page does not send it again. The history of the entry shows whether it arrived. A missing entry in the list proves nothing, because somebody may have moved it.
- The page names people by their work name, and adds the end of the ID when a name is missing or shared. It clears all entries and names when the facility or session changes.

The staff proxy at `/shifts/api` forwards only the facility list and these seven operations.

## Equipment stops

`/stops` lets the owners and managers of a facility stop new bookings for one resource or the whole facility. Staff can read the stops and the affected bookings. The rules are in [ADR-0055](https://github.com/sauna-studio/sauna-docs/blob/main/docs/adr/0055-inventory-block-management.md) and the [API guide](https://github.com/sauna-studio/sauna-api/blob/main/docs/LOCAL_FACILITY_HTTP.md#設備停止と影響する予約).

- The page loads the signed-in person's facilities. A single facility opens directly. The role only decides which controls appear. The API checks every request.
- Registration takes two steps and neither scope is preselected. All times are entered and shown in Japan time, whatever the device uses.
- The conditions and one random key are fixed at the confirmation step. If the reply is lost, the page keeps both and sends them again only on request. The key exists only in memory. After a reload, check the list before registering again.
- Registering changes no reservation. The affected list can still show a booking as confirmed after the customer cancelled it.
- The page checks the session before each operation and before it shows the result. It also checks when the tab is shown again. It clears the data when the session ends or changes, and the form when the facility changes.

From the affected bookings, any member can check the state of a confirmed or unpaid booking. Owners and managers can cancel a paid booking before the first visit, under [ADR-0059](https://github.com/sauna-studio/sauna-docs/blob/main/docs/adr/0059-facility-cancellation.md). The screen shows the full refund, warns when seats would return to sale, and says that the customer is not contacted automatically. Acceptance is never shown as a completed refund. After a lost reply the reason and the key stay fixed. The person can look at the booking again or send the same request again. The sauna-api executable has no protected cancellation connection yet, so it answers 503 to these operations.

The staff proxy at `/stops/api` forwards only the facility and resource lists, the four stop operations, and the booking state and cancellation to the fixed API. It checks the origin, Fetch Metadata, a single staff cookie, the CSRF token, the key, the query and the body, and validates every reply.

Browser tests use synthetic replies. To try the real API, use a disposable database with synthetic memberships and sessions. No page or API assigns a membership.

## Product prices

`/prices` lets the owners and managers of a facility change the unit price of a product. Staff can read the price and its history. The rules are in [ADR-0056](https://github.com/sauna-studio/sauna-docs/blob/main/docs/adr/0056-product-price-changes.md) and the [API guide](https://github.com/sauna-studio/sauna-api/blob/main/docs/LOCAL_PRODUCT_CATALOG.md#単価の変更と履歴).

- A change takes two steps. The confirmation names the facility, the product and both prices. The request carries the price and revision that were on the screen.
- If someone else changed the price first, nothing is overwritten. The page reads the price again and keeps the typed amount for a new decision.
- If the reply is lost, the page does not send the change again. It offers only to read the price and history until the person has seen the current state.
- A price of zero needs an extra look, because a booking with a total of zero cannot start checkout or be confirmed.
- The API lists at most 100 products per facility. The page says so when the list is full.

## Opening days and sales rules

`/schedule` lets the owners and managers of a facility set the slot length of a sauna, the check-in and check-out times of an overnight tent, and the opening hours of each day. Staff can read them and their history. The rules are in [ADR-0057](https://github.com/sauna-studio/sauna-docs/blob/main/docs/adr/0057-product-schedule-changes.md) and the [API guide](https://github.com/sauna-studio/sauna-api/blob/main/docs/LOCAL_PRODUCT_CATALOG.md#営業日と販売規則の変更と履歴).

- A person picks a period of up to 366 days and the weekdays in it. The page reads the current values of that period and sends only the days that differ. The confirmation lists them. Weekly patterns are not stored, and public holidays need their own change.
- The rule and the days can change in one request. A product without conditions cannot get a rule. The API refuses that, and the page names it as a possible cause.
- Closing at 0:00 means the end of the day (24:00). All dates and times are in Japan time.
- Existing holds, reservations and payments stay. After a change the page says how many holds, reservations and staff allocations overlap the changed days. It does not list or cancel them.
- Conflicts and lost replies work as on the price page. After a conflict only the fields that the person edited keep their input.

## Product settings

`/products` lets the owners and managers of a facility change the name, the conditions (capacity, duration, nights) and the publication of a product. Staff can read them and their history. The rules are in [ADR-0058](https://github.com/sauna-studio/sauna-docs/blob/main/docs/adr/0058-product-settings-changes.md) and the [API guide](https://github.com/sauna-studio/sauna-api/blob/main/docs/LOCAL_PRODUCT_CATALOG.md#商品名利用条件公開状態の変更と履歴).

- One confirmation can cover all three. It lists only what differs, and only that is sent.
- Publishing shows the current price and sends it with the price and schedule revisions that were read. If one of them changed, the API refuses and the page reads the settings again.
- A product that was marked as published without conditions is not visible to customers. When its conditions are set, the page asks whether to publish it.
- The capacity of a private sauna is not compared with the seats of its equipment. The confirmation says so.
- Existing holds, reservations and payments stay. A reservation keeps the product name from its creation.
- Input that equals the current value is dropped, so it cannot undo a later change by someone else.

`/products`, `/prices` and `/schedule` share the product selection and the change flow in `src/lib/staff/product-page.svelte.ts`. All staff screens share the session and facility handling in `src/lib/staff` and the request checks in `src/lib/server/staff-proxy.ts`. Each has its own proxy path and route list, so one screen cannot reach the operations of another.

## Passkey management

Authenticated users can list their own credentials and authorize addition using fresh signed UV, then explicitly create the new Passkey in a separate action. Revocation requires confirmation of the selected target and an assertion from another active key. The server protects the last active key and the ten-key limit even under concurrency. Successful changes revoke all account sessions and require login again. Credential count does not identify physical devices; full-loss recovery is not provided. No credential/key/session values are persisted in browser storage.

The real management auth test uses two ephemeral CDP authenticators without exporting keys. For the staff suite, the customer production preview must also run at localhost:5173 to bootstrap an account through the customer enrollment UI; staff anonymous enrollment remains forbidden. Keep canonical ports free for the corresponding Playwright-managed server. `test:auth` is separate from synthetic public UI E2E and requires the updated API and PostgreSQL.
