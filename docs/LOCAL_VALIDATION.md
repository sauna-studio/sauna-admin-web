# ローカル検証記録 — 2026-11-01

Bun 1.4.4で実行。GitHub ActionsではなくローカルmacOSの検証。

- `bun install --frozen-lockfile`: 成功。lockfile変更なし。
- `bun run check`: 成功、0 errors / 0 warnings。
- `bun run lint`: Prettier / ESLintとも成功。
- `bun run test:unit`: 2 files / 19 tests成功。Bun runtime、人数整数1–12、不正入力、固定API接続先、公開レスポンス投影、非string version拒否を検証。
- `bun run test:e2e`: production buildとofficial Bun adapterでの起動を含め、desktop Chromium / モバイル幅Chromiumで計6 tests成功。
- `git diff --check`: 成功。

独立Review Agentによる指摘: `/version`の配列値がRegExpの文字列coercionで受容される問題を修正。両fieldのtypeof guardとarray/null/number/objectの回帰テストを追加した。顧客画面の入力競合対応はsauna-web側の検証記録を参照。本管理者shellにはフォーム入力・認証・管理機能を配置していない。

`bun run api:smoke`も成功。Apple container上で稼働するSauna APIへ固定127.0.0.1:8080経由で実接続し、health status=ok / apiVersion=1.0.0 / version=0.1.0を確認した。UIはこの診断に依存せず、内部診断を表示しない。Safari MCP未接続、Safari/iOS実機、外部API認可、遠隔CI、デプロイは未検証。

独立Review Agentの最終再検証もcheck / lint / unit19 / production build / E2E6 / api:smoke / diffcheckすべて成功。非string version拒否をBun直接呼出でも再現確認し、顧客の入力巻戻り修正も再確認した。未解決blocking指摘なし。GitHub上のCodexレビューとCIはローカル限定作業のため未依頼・未実行。

Foundation PR preparation: refreshed frozen install, type check (0 errors/warnings), lint, unit 19 and production build successfully. Added read-only, SHA-pinned Bun CI for these checks and the existing public-shell Playwright tests. PR creation is now authorized by the latest user instruction; remote CI results are pending until they actually run.

## Passkey staff UI and BFF

Added `/auth` (login/logout only; no anonymous staff enrollment), generated OpenAPI client and a fixed seven-path local BFF. Exact `http://localhost:5174` Origin and Fetch Metadata are required; only staff flow/session cookies and CSRF are forwarded to fixed `127.0.0.1:8080`. Redirects are rejected, body reads are bounded at 128 KiB, and one 10-second deadline covers request read, fetch and response read. Cookies retain Secure/HttpOnly/SameSite=Strict and all responses are no-store. Workspace membership and management permission remain unimplemented and the UI states this explicitly.

Type check (0 errors/warnings), lint, production build, unit tests and existing six public-shell E2E cases passed. Unit regressions cover origin/route restrictions, cookie isolation/duplicates, bounded/cancelled streams, safe errors, native JSON credential APIs and generated client requests. Bun 1.4.4 misreports native Request.credentials='same-origin' as 'include'; tests assert the constructor input without changing browser policy.

Dedicated `bun run test:auth` requires production build and the local API/PostgreSQL. It uses canonical localhost:5174 and verifies signed-out staff UI/enrollment denial, without claiming an authorized staff session. Trace/video/screenshots are off in both configs; no HAR/storage state/private keys are recorded. Safari/iOS, real authenticators and Workspace authorization remain unverified.


Final local auth integration: discovered adapter-bun 1.0 reads build-time `paths.origin`, not adapter-node's runtime `ORIGIN`. Configured the fixed canonical origin in Kit and added a raw Host equality guard, with missing/wrong/duplicate Host regressions. CSRF checks remain enabled. The real Chromium customer resident/UV suite passed three repetitions (registration 204 does not authenticate; assertion required; Secure/HttpOnly/Strict cookie hidden from JS; reload; logout; sign-in again; revoke-all 204 awaited; session then 401). The staff suite passed three repetitions (login UI ready, no enrollment, no Workspace/management authorization claim). Local API uses real PostgreSQL via Apple container. Initial intermittent Chrome GREASE clientData rejection was reproduced using key names only and resolved by the API verifier's W3C-compatible unknown-key handling; no raw values were logged. The source test no longer inspects clientData after diagnosis.

Added synthetic UI regressions for unsupported browsers, cancelled requests, and expiry clearing in-memory session state and prompting sign-in. Existing plus new desktop/mobile Chromium E2E cases total 12 successful per repository. Safari/iOS and real platform authenticators remain unverified. These are local checks; latest GitHub head CI/Codex is still a separate merge gate.


## Fresh-UV credential management (2026-11-01)

The OpenAPI snapshot matches API credential-management source a5f30e2 byte-for-byte; types were regenerated with api:generate. Six exact management routes were added to the existing BFF allowlist without widening Origin/Host/cookie/deadline/body/redirect policies. Users can list their own credentials, authorize addition with an existing signed UV assertion, explicitly create the new credential, and confirm revocation using another key. Successful changes clear in-memory session metadata and require login again. Staff anonymous enrollment and facility/Workspace authorization remain unavailable.

Frozen Bun install, check (0 errors/warnings), lint, unit 70 cases, production build and synthetic desktop/mobile E2E 20 cases passed. The UI regressions cover the last key, selected-target confirmation, separate addition actions, and pending-prompt cancellation on SPA navigation without submitting a proof. A late authenticator result after cancellation is rejected before finish submission. The two-stage options fixture uses a distinct creation nonce. Independent Review also ran the management/BFF unit subset and reviewed cancellation and profile separation; Security reviewed the exact route/cookie/CSRF boundary.

With the updated host API and real PostgreSQL18 on Apple container, the separate real-auth suite passed both cases. Two virtual authenticators (internal and USB) performed actual signatures/UV: existing-key confirmation, second-key creation, all-session logout, second-key login, first-key revocation, second-key login and last-key protection. The staff management test bootstrapped only through the customer UI and confirmed that its change also invalidated the existing customer-profile session. No private keys or credential dumps were extracted, and cookie values were not logged; trace/video/screenshots/HAR/storage state remained disabled. Safari/Apple devices and full-loss recovery remain unverified/unimplemented.

Bun 1.4.4 still reports Request.credentials as include for a same-origin constructor input. The temporary unit-test input probe is tracked at https://github.com/sauna-studio/sauna-web/issues/13; this is separate from the real browser/BFF result and does not relax credentials policy. API workaround trackers #47–#51 remain open. Latest-head GitHub Codex/CI and API PR54 merge are separate gates, not implied by local checks.

Follow-up session-change guard: after a failed management attempt, re-read the session and discard cached account/intent/list state if its user ID or CSRF no longer matches. This detects another-tab re-login when revalidation occurs, not an idle cross-tab synchronization service. Independent Review/Security approved the fail-closed comparison. Updated check/lint/unit/build passed, and synthetic desktop/mobile E2E increased to 22 successful cases per repository. The crypto/BFF success flow was unchanged; the real-auth suites had also been rerun against API runtime44c4d1a and passed two cases per profile.

## Equipment stops (Admin Web #65, 2026-12-26)

Chromium ran against the production build of this app, the sauna-api executable and a disposable PostgreSQL 18.6 with two facilities. All accounts and sessions were synthetic and inserted directly, so Passkey sign-in was not part of this check. A manager selected a resource, registered a stop, saw one affected allocation and released the stop. A staff member saw the stop without the controls to change it. The API answered 404 to a direct registration by that staff member and to a request for the other facility. Accounts without a facility and visitors without a session saw no data.

Synthetic browser tests cover lost replies, refusals, role changes, facility switching and session changes at desktop and emulated mobile widths. Screen readers, physical devices and other browsers were not tested.

## Product prices (Admin Web #67, 2026-12-27 JST)

Chromium ran against the production build, the sauna-api executable and a disposable PostgreSQL 18.6 with synthetic accounts and sessions. One manager changed a price. A second page of the same account still showed the old price, was refused, read the new price and then applied its own change. The history showed both changes. A staff member could read the price but had no controls, and the API answered 404 to a direct change and to a request for the other facility. The equipment stops were checked again after the shared code moved. Passkey sign-in was not part of this check.

Synthetic browser tests cover lost replies, conflicts, invalid amounts, unrecorded changes, paging, role differences and session loss at desktop and emulated mobile widths.

## Opening days and sales rules (Admin Web #69, 2026-12-27 JST)

Chromium ran against the production build, the sauna-api executable and a disposable PostgreSQL 18.6 with synthetic accounts and sessions. A manager set the first rule of a shared sauna together with 365 opening days. A second page of the same account still showed the old state, was refused, read the new state and then closed one day. The history showed both changes. A staff member could read the schedule but had no controls, and the API answered 404 to a direct change and to a request for the other facility. The price screen was checked again after its product flow became shared code. Passkey sign-in was not part of this check.

Synthetic browser tests cover lost replies, conflicts before and after the review, dates that pass while the page is open, half-typed dates, day tents without a rule, paging and role differences at desktop and emulated mobile widths.

## Product settings (Admin Web #71, 2026-12-28 JST)

Chromium ran against the production build, the sauna-api executable and a disposable PostgreSQL 18.6 with synthetic accounts and sessions. A manager changed the name and capacity of a shared sauna. A second page of the same account still showed the old settings and tried to publish it. It was refused once for the settings and once more after the price had changed, and then published the product with a warning about the price of zero. The history showed both recorded settings changes. A staff member could read the settings but had no controls. The API answered 404 to a direct change and to a request for the other facility, and the page's proxy did not accept the removed operation. The price and schedule screens were checked again. Passkey sign-in was not part of this check.

Synthetic browser tests cover lost replies, conflicts, input that was put back, products without conditions, overnight tents, older names, refusals, paging and role differences at desktop and emulated mobile widths.
