# Hongwang implementation plan

The roadmap from the finished foundation to launch and beyond. Work through the milestones in
order unless a milestone says it can run in parallel. Tick boxes (`- [x]`) as tasks land, and
update the status column in `docs/modules.md` when a module ships.

Sources of truth:
- System design whiteboard: https://claude.ai/artifact/EEDC2o3hTRTPfWTqfm4wuq (summarised in `docs/architecture.md`)
- UI designs: `docs/design/*.dc.html` (board → route map in `docs/design/canvas.json`)
- Conventions: `CLAUDE.md`. Module ownership: `docs/modules.md`

**Library first.** Before writing custom code, look for a maintained library that already does the
job, and use it. Write custom code only for what is specific to Hongwang (the booking rules,
pricing, the screens), or when the review in P0 shows the library costs more than it saves.

---

## 1. Where we are

The foundation and the five MVP modules are built and were verified on 2026-11-17 against a real
Postgres 18 + PostGIS 3.7 and Redis 8.

| Area | State |
|---|---|
| Monorepo, shared contract, DB schema + migrations, seed | Done |
| Auth & Accounts (A4, B6) | Done: email, phone code, reset, sessions, account page |
| Listings & Search (A1, A2, B5) | Done: PostGIS map search, listing page, saved, listing + photo API |
| Bookings & Payments (A3, B1, B2) | Done: state machine, reserve card, simulated + Stripe checkout, trips, cancellation refunds |
| Host Dashboard (C1–C6, basic C7) | Done: Today, listings, 8-step editor, calendar, reservation, onboarding (ID and payouts stubbed) |
| Notifications & Workers | Done: 13 email templates, email worker, preferences, booking timeouts + sweep |
| Tests | 452 API unit tests, 6 shared tests, 7 DB e2e tests including "50 parallel bookings, exactly 1 wins" |
| Not built | Inbox (B3), Reviews (B4), Earnings/payouts (C7), Admin console (D1), monthly stays |

Placeholders shown as "coming soon" in the UI: Message host/guest, Ask to change dates, Send special
offer, Report a problem, Download receipt (PDF), Request data download, ID document upload,
Stripe payouts setup.

---

## 2. Definition of done (every module)

A module or feature is done when all of these hold:

- [ ] **Library first**: before custom code, checked for a maintained library (section 4 criteria); the choice is noted in the PR.
- [ ] **Contract**: request schemas and response DTOs in `packages/shared/src/schemas/<module>.ts`, route list in the header comment.
- [ ] **Data**: tables in `apps/api/src/database/schema/`, generated migration (`pnpm db:generate --name=<what>`), hand-written SQL (constraints, triggers) in a `--custom` migration, seed data for the demo.
- [ ] **Authorization**: CASL rules in `src/authz/ability.ts` that match the whiteboard role matrix; no hand-rolled role checks.
- [ ] **API**: NestJS module with DTOs via `createZodDto`, `AppException` error codes, unit tests for the rules (`*.spec.ts`).
- [ ] **DB tests**: e2e tests in `apps/api/test/` for every constraint, race or SQL query that unit tests can't prove.
- [ ] **Jobs**: producers enqueue on `QUEUES.*`; consumers live in the module's `*.worker.module.ts`; every handler is idempotent.
- [ ] **Email**: new templates added to `EMAIL_TEMPLATES` + `EmailTemplateData` and rendered in the notifications module.
- [ ] **Web**: pages match their design board, work at phone width, meet the accessibility rules in `CLAUDE.md`, and have loading, empty and error states.
- [ ] **Verified**: `pnpm typecheck`, unit tests and e2e tests are green, both apps build, and the main flow has been clicked through against the local database.
- [ ] **Docs**: `docs/modules.md` status updated; new env vars added to `.env.example`.

---

## 3. Roadmap

| # | Milestone | Design boards | Depends on | Size | Can run in parallel with |
|---|---|---|---|---|---|
| **P0** | **Library-first review of the current code (do this first)** | — | — | S–M | — |
| M0 | Harden the MVP and ship to staging | — | P0 | M | — |
| M1 | Inbox with contact masking | B3 | M0 | L | M2 |
| M2 | Double-blind reviews | B4 | M0 | M | M1 |
| M3 | Admin console: identity checks, listing moderation, users, audit log | D1, C1 step 2 | M0 | L | M1, M2 |
| M4 | Payouts with Stripe Connect, and disputes | C7, C1 step 3, D1 disputes | M3 | L | — |
| M5 | Monthly stays (differentiator) | needs new designs | M4 | L | — |
| M6 | Product polish backlog | B2, B5, B6, C6 | M1 | M each | anything |
| — | Platform track (CI, observability, security, performance, i18n) | — | — | ongoing | everything |

Production launch gate: **M0 + M3 + M4**. Listing moderation and real KYC must replace
`AUTO_APPROVE_LISTINGS`, and hosts must actually get paid, before real money moves. M1 and M2 are
strongly recommended for launch, since the UI already points at messaging and reviews.

Sizes: S ≈ a day or two, M ≈ about a week, L ≈ two weeks or more, for one developer with agents.

---

## 4. P0 — Library-first review of the current code (do this first)

**Goal:** before building more, check the hand-written code from the foundation against existing
libraries. Replace it where a library saves real time or risk; keep it where the current code is
small, tested and simpler. When every item below has a decision, move on to M0.

### 4.1 How to decide

Use a library when it is:
- **maintained**: a release in the last 6–12 months, issues answered;
- **widely used and trusted**, especially for security-sensitive code (auth, crypto, payments, HTML escaping);
- **permissively licensed** (MIT, Apache-2.0, BSD, ISC);
- **a fit for the stack**: TypeScript types, works with NestJS 11 / Next.js 16 / Drizzle, no lock-in we can't undo;
- **a net saving**: it removes meaningful custom code or risk, without forcing a rewrite bigger than the benefit.

**Keep the custom code** when it is short, covered by tests, and the library would add more
weight, setup or migration than it removes. "Keep" is a fine outcome: the point is a deliberate choice.

For each item: read the current code, try the library in a spike branch if needed, write the
decision (Keep / Replace / Later) and one line of reason in the table, then do the replacements
with the existing tests still green.

### 4.2 Current custom code to review

| # | Area | Current custom code | Library to evaluate | What it would save | Initial lean | Decision |
|---|---|---|---|---|---|---|
| 1 | Auth and sessions | `apps/api/src/modules/auth/*`, `users/sessions.service.ts`, `common/auth.ts` (~650 lines: JWT, refresh rotation, cookies, Google OAuth, guard) | **Better Auth** with its Drizzle adapter (email/password, sessions with revocation, Google, phone-number plugin, rate limits) | Most auth code; also fixes the 15-minute revoked-session gap (M0) | Evaluate: biggest saving, biggest change (its own tables, NestJS integration, `MeDto` mapping) | **Keep**: it fits technically, but requires an email on every user (we're phone-first) and exposes routes we'd have to fence off; the revocation gap is a small guard change. Spike in 4.4 |
| 2 | Phone sign-in codes | `auth/otp.ts`, `auth/sms.service.ts` (log driver only) | **Twilio Verify** (codes, expiry, retries, fraud protection, real SMS), or Better Auth's phone plugin with an SMS sender | OTP storage and rate rules; gives real SMS (M6 item) | Replace when SMS goes live | **Later**: decide with the M6 SMS provider. Our codes are already HMAC'd, rate-limited and have a resend cooldown; Verify adds real SMS and SMS-pumping protection behind `SmsService` |
| 3 | Phone number parsing | regex in `packages/shared/src/schemas/auth.ts`, `apps/web/src/lib/auth/phone.ts` | **libphonenumber-js** | Correct validation and formatting per country; M1 contact masking needs it anyway | Replace | **Replaced** (2026-11-22): `@hongwang/shared/phone`, a separate entry so its ~130 KB metadata loads only on /login and /account. Mobile-only validation (landlines refused), local formats accepted, the API's phone DTOs check real mobiles |
| 4 | Email templates | `notifications/templates/layout.ts`, `parts.ts` and 13 templates (~600 lines incl. HTML escaping), dev preview controller | **React Email** (`@react-email/components` + `render`) | Hand-built table HTML and escaping; comes with a preview server; M1–M5 add about 10 more emails | Evaluate | **Keep**: templates are already typed content blocks (16–50 lines, never HTML), with one escaping point, a plain-text version from the same source, a dev preview route and tests. React Email would add React and JSX to the API and a rewrite for no new capability. Revisit if emails outgrow the blocks (M5 invoices) |
| 5 | Code input | `apps/web/src/components/auth/otp-input.tsx` (106 lines) | **input-otp** | Paste, SMS autofill, focus and accessibility handling | Replace | **Replaced** (2026-11-22): one labelled input drawn as six boxes; pasting the whole SMS keeps just the code |
| 6 | Stay date helpers | `packages/shared/src/dates.ts` (57 lines) | **date-fns** + **@date-fns/tz** (date-fns is already in the web app) | One date library everywhere | Evaluate (small and tested; keep if the swap adds churn) | **Keep**: string and UTC arithmetic on `YYYY-MM-DD`, so no server-timezone bugs (date-fns works on local-time `Date`s and would add two packages to the shared bundle). Direct tests added; they pass under Bangkok and Los Angeles time. date-fns stays for display formatting in the web app |
| 7 | Worker shutdown | `notifications/worker-lifecycle.ts` (64 lines) | `@nestjs/bullmq`'s own shutdown handling | Delete it if the module already closes workers gracefully on SIGTERM | Evaluate | **Keep**: `@nestjs/bullmq` closes workers in `onApplicationShutdown`, the same phase that closes the pg pool and SMTP, with no order between modules, so a running job could lose its connections. Ours drains a phase earlier with a 25 s cap |
| 8 | Date-range click logic | `apps/web/src/components/search/range.ts` | **react-day-picker** `mode="range"` (already used for the calendar) | Duplicate selection logic | Evaluate | **Keep**: react-day-picker already draws it; only the 23-line click rule is ours. Range mode treats a day as selectable or disabled, but a booked night must stay clickable as a check-out day without letting anyone sleep over it |
| 9 | Booking refs | `bookings/booking-ref.ts` | **nanoid** `customAlphabet` | A few lines | Replace (trivial) | **Keep**: 10 tested lines on `crypto.randomInt`; nanoid 6 is ESM-only, so it would need a Jest workaround to save four lines |
| 10 | Web API client | `apps/web/src/lib/api/client.ts` (99 lines: fetch, refresh once, errors) | **ky** (hooks, retry), or **openapi-fetch** + **openapi-typescript** generated from the API's OpenAPI doc | Fetch boilerplate; generated types | Keep (the contract is already shared through zod) | **Replaced with axios** (2026-11-22, owner's call over a Keep recommendation): `apiFetch`/`serverFetch` keep their signatures. The 401 refresh-and-retry is an interceptor, `serverFetch` uses axios's `fetch` adapter so Next.js caching still applies, and storage uploads (`uploadFile`) now report progress. Costs about 60 KB of raw client JS |
| 11 | PostGIS point reading | `database/schema/types.ts` (WKB + GeoJSON parsing) | **wkx**, or select `ST_AsGeoJSON` in queries | A small parser | Keep (small, tested against real PostGIS) | **Keep**: about 40 lines with tests, and it reads both shapes Postgres returns (WKB and relational-query GeoJSON) |
| 12 | Local upload driver | `infra/storage` local HMAC upload controller | MinIO locally, so only the S3 driver remains | One code path less | Keep while there's no Docker locally | **Keep** (decided 2026-11-24): local disk is the development storage for good; staging and production use S3 (R2). MinIO stopped publishing free Docker images in October 2025, so it left docker-compose, and `loadEnv` refuses `local` in production |
| 13 | Google OAuth exchange | `auth/google-oauth.service.ts` (authorize URL, code exchange, ID token) | **arctic** (MIT, OAuth 2.0 clients incl. Google and LINE, PKCE) | Hand-rolled token exchange; LINE Login later without a new client | Evaluate (added after the row 1 spike; likely ESM-only, see 4.4) | **Later**: adopt together with LINE Login, when a second provider makes a shared client pay off. Today it's one provider in about 40 lines, and arctic is ESM-only (Jest workaround). PKCE, which arctic would bring, goes into M0 now (5.2) |

Already on libraries, no action: CASL, `@node-rs/argon2`, `ua-parser-js`, nestjs-zod, `@nestjs/throttler`,
BullMQ, the Stripe and AWS SDKs, nodemailer, react-day-picker, dnd-kit, react-map-gl/MapLibre,
TanStack Query, react-hook-form, nuqs, Radix, sonner.

### 4.3 Libraries to use in upcoming milestones

Start from these instead of writing custom code (each still goes through the 4.1 check):

| Milestone | Need | Library |
|---|---|---|
| M0 | Lint, unit tests, browser tests | typescript-eslint, Vitest + Testing Library, Playwright |
| M0 | Security headers | helmet |
| M1 | Find phone numbers, emails, links in messages | libphonenumber-js (`findPhoneNumbersInText`), linkifyjs |
| M1 | Real-time messages | NestJS `@Sse()` with Redis pub/sub (built in), or socket.io with its Redis adapter |
| M3 | ID document and selfie checks | **Stripe Identity**, instead of building document review (verify Thai ID support first) |
| M3 | Queue dashboard | Bull Board (`@bull-board/nestjs`) |
| M4 | Payouts | Stripe Connect (existing `stripe` SDK) |
| M4 / M6 | CSV export, PDF receipts and tax statements | csv-stringify, `@react-pdf/renderer` |
| M5 | Monthly invoice schedule | BullMQ job schedulers (already installed) |
| M6 | Thai language | next-intl |
| M6 | LINE messages, web push, SMS | `@line/bot-sdk`, web-push, Twilio SDK |
| M6 | Data export zip | archiver |
| Platform | Error tracking | `@sentry/nestjs`, `@sentry/nextjs` |

### 4.4 Row 1 spike: Better Auth (2026-11-22) — decision: Keep

Branch `spike/better-auth` (reference only, not for merge): `better-auth@1.7.27` on our own tables,
a drop-in guard and 8 e2e tests against real Postgres, all green.

**It fits technically.**
- Runs in our CommonJS NestJS build on Node 22, because Node can `require()` ES modules. Jest
  can't until Node 24.9; the branch's `apps/api/jest.esm.js` compiles those packages with swc.
- No community Nest adapter is needed. Mounted on Express at `/api/auth/{*any}` ahead of Nest's
  router, it leaves Nest's JSON body parser and the Stripe webhook's raw body alone.
- It maps onto `users` and `sessions` (plus new `auth_accounts` and `auth_verifications` tables),
  keeps uuid ids, and verifies our existing argon2 hashes.
- It covers today's flows, including the phone sign-up name step and suspension checks, and
  revokes sessions immediately.

**Why we keep the custom code anyway (Hongwang's rules)**
- **Phone-first accounts.** Better Auth requires an email on every user, so phone-only Thai users
  would get placeholder addresses. Every reader of `users.email` would then have to know about
  them: booking emails, Stripe customers, admin search (M3), contact reveal (M1) and data export.
  Placeholders can also be squatted: signing up by email with someone's placeholder address
  blocks that phone number from signing up.
- **Route surface.** It serves about 30 core routes plus plugin routes. For example,
  `/update-user` accepts `image` (our `avatar_url`), which would let any user set an arbitrary
  avatar URL and skip our upload check. Each one has to be found and switched off
  (`disabledPaths`), and checked again on every upgrade (releases come every few days).
- **Our code is stricter where it matters.** We hash refresh tokens and phone codes (Better Auth
  stores both in plain text), detect refresh-token reuse, enforce a 45-second resend cooldown (SMS
  cost and pumping) and keep login timing equal.
- **Copy and language.** The API returns the design's wording. Better Auth's English messages would
  have to be mapped on the web before Thai (M6).
- **The main gain is small without it.** The revocation gap closes with one session lookup in our
  guard (M0, 5.2). CSRF needs an origin check, which is also small.

**Revisit** if the roadmap adds several of LINE Login, passkeys, 2FA or a native app. Until then,
use libraries for the risky parts only: arctic for OAuth (row 13), Twilio Verify for SMS codes
(row 2), libphonenumber-js (row 3) and input-otp (row 5).

**Done when:** every row in 4.2 has a decision, the "Replace" items are merged with tests, typecheck
and builds green, and `CLAUDE.md` reflects any library that changes how modules are written (for
example a new auth library or React Email).

**Status (2026-11-22):** all 13 rows decided: 3 replaced (libphonenumber-js, input-otp, axios), 8 kept,
2 later (Twilio Verify with the M6 SMS provider, arctic with LINE Login). Tests, typecheck and builds
are green, and `CLAUDE.md` notes the separate `@hongwang/shared/phone` entry. P0 is done once branch
`p0/session-revocation` is merged.

---

## 5. M0 — Harden the MVP and ship to staging

**Goal:** the MVP is committed, tested in CI, safe enough to expose, and running on a staging URL
with Stripe test mode.

### 5.1 Repository and tooling
- [x] Initial commit of the foundation; feature branches and PRs from here on.
- [x] Branches (2026-11-22): work goes on short-lived branches off `dev` and merges back into `dev`; `main` is production and only takes merges from `dev` (`CLAUDE.md`, "Branches").
- [x] ESLint (flat config) for `apps/api`, `apps/web` and `packages/shared`, run by `pnpm lint`; fix or suppress the existing findings. Done 2026-11-22: ESLint 9 (eslint-config-next's plugins don't support 10 yet) with typescript-eslint's type-aware rules, shared in `eslint.base.mjs`, plus Next's presets for the web. All 104 findings fixed, or settled with a commented rule choice; `--max-warnings=0`.
- [x] GitHub Actions CI on pushes and pull requests to `dev` and `main`: install, typecheck, lint, unit tests, DB e2e tests (service container `postgis/postgis`), and both production builds. `.github/workflows/ci.yml`; first green runs 2026-11-22 on PR #1 and on `dev` (checks about 1.5 min, DB tests 46 s). No Redis service until a test needs one (today's tests mock the queues). In CI the DB tests fail instead of skipping when the database is missing.
- [x] Commit messages follow Conventional Commits, checked by commitlint (`@commitlint/config-conventional`) in a husky `commit-msg` hook and in a CI job on pull requests into `dev`. Done 2026-11-25. Commits from before it (up to `b6af38f`) keep the old "Topic: summary" style, so the CI job skips pull requests from `dev` into `main`.
- [x] Local dev doc for Homebrew (Postgres + PostGIS on :5432, Redis) next to the Docker path in `README.md`. Done 2026-11-22 ("Without Docker: Homebrew on macOS"); its steps were run against a scratch database.
- [x] Optional local mail catcher (Mailpit) so emails can be seen end to end. Done 2026-11-24 with the Docker setup: `pnpm infra:up` starts Mailpit (SMTP :1025, inbox at http://localhost:8025), which the default `SMTP_URL` already targets; a password-reset email went through the worker and arrived. The Homebrew setup still has no mail catcher.

### 5.2 Correctness and security
- [x] **Revoked sessions end immediately.** `JwtAuthGuard` currently trusts the access token for its full 15 minutes after sign-out-elsewhere, password change or account deletion. P0 kept the custom auth (4.4), so the guard looks up the token's session on every request (`SessionsService.findActive`: one primary-key read joined to `users`). A revoked or expired session, or a suspended or deleted user, counts as signed out, and the role comes from the database. Chosen over a Redis revocation set: the database is already on every request's path, and there's no Redis-outage case to decide. Add a short Redis cache only if profiling asks for it.
- [x] **Idempotent booking creation.** `POST /bookings` commits before it reads the DTO; if the read fails, the guest sees an error while the dates are held. Accept an `Idempotency-Key` header on `POST /bookings` and `POST /payments/intent`, and have the reserve card retry safely. Done 2026-11-27. `POST /bookings` takes an optional `Idempotency-Key` (contract in `packages/shared/src/schemas/common.ts`; `@IdempotencyKey()` in `src/common/idempotency.ts`). The key is stored on the booking in the same transaction (`bookings.idempotency_key`, unique per guest). A retry returns that booking as it is now and re-runs its deadline jobs and request emails, which now have fixed job ids so they aren't sent twice. The same key for a different stay is 422 `IDEMPOTENCY_KEY_REUSED`, and a same-key request that loses a race gets the winner's booking. The reserve card keeps one key per attempt and retries network errors and 5xx twice. Library check: `@node-idempotency/nestjs` (MIT, ~14k weekly downloads, last release October 2025) caches responses outside the booking transaction, so it can't cover a commit followed by a failure; the custom code is a column, an index and about 60 lines. `POST /payments/intent` needed no header: a retry already reuses the booking's open intent, and two first calls send Stripe the same idempotency key (comment on `PaymentsService.createIntent`). Tests: unit tests, plus DB e2e tests running 10 parallel attempts with one key (instant book) and 5 (request to book). Checked over HTTP (repeat → same hold, no key → 409, different guest count → 422, malformed key → 400) and in the browser (Reserve stores the card's key; checkout opens). Not exercised in the browser: the automatic retry after a network failure.
- [x] **Security headers**: `helmet` on the API; CSP, `frame-ancestors`, `Referrer-Policy` and `Permissions-Policy` on the web app. Done 2026-11-22. API (`src/common/security-headers.ts`): helmet with a "load nothing" CSP and HSTS in production (no CSP in development, where Swagger and the email preview are HTML pages), and `Cross-Origin-Resource-Policy: same-site`. Web (`src/lib/security-headers.ts`, wired in `next.config.ts`): a CSP allowing exactly Stripe, the map style's host, storage (`STORAGE_ORIGINS`) and the `remotePatterns` image hosts, plus X-Frame-Options, Referrer-Policy, Permissions-Policy, and HSTS in production. Checked in the browser with no violations: home and search maps, listing, account (avatar upload), trip, checkout, host dashboard, editor location map and photos, calendar. Not exercised: Stripe Elements (no test keys locally; the 5.3 test-mode run covers it).
- [ ] **Script CSP without `'unsafe-inline'`** (follow-up to the security headers): the App Router inlines its data scripts, so removing it needs a per-request nonce set in `src/proxy.ts` (on every page route, not just private ones) and dynamic rendering for all pages. Worth it before launch; measure the cost of losing static pages.
- [x] **CSRF review**: cookies are `SameSite=Lax` and mutations are JSON-only. Confirm the API rejects non-JSON `Content-Type` on mutations, or add a double-submit token. Done 2026-11-27. The review found that Nest's default body parser also accepted form-encoded bodies, and nothing checked `Origin`, so login CSRF (no cookie needed) and requests from another subdomain of the site were open. Fixed with a global `CsrfGuard` (`src/common/csrf.ts`, registered before throttling and auth) for POST, PUT, PATCH and DELETE. An `Origin` that isn't `WEB_ORIGIN` or the API itself is 403. A form-style body (`application/x-www-form-urlencoded`, `multipart/form-data`, `text/plain`) is 415 `UNSUPPORTED_MEDIA_TYPE`. Clients without an `Origin` (servers, Stripe, curl) still pass. No double-submit token was needed. Checked over HTTP: a foreign origin is refused, form-encoded and text/plain bodies are refused, and the web app's requests pass, both direct and through the `/api` rewrite.
- [x] **Deadlock between parallel date-holding writes** (found while testing this batch): two transactions putting overlapping nights into `bookings_no_overlap` could each wait on the other's uncommitted row, and Postgres aborted one with 40P01 instead of a clean 409. The "approving one when the dates are taken" DB test failed about 3 runs in 4 in isolation. Fixed 2026-11-27: create and approve take the listing row lock first (`lockListingDates`, `FOR NO KEY UPDATE`), which serializes them per listing. Afterwards: 0 failures in 15 isolated runs and 6 full-suite runs. Payment confirmation doesn't take the lock yet; it only re-indexes a row that already holds its dates.
- [x] **PKCE for Google sign-in** (found in P0 row 13): add an S256 `code_verifier` to the OAuth state cookie and send `code_challenge` / `code_verifier` in `GoogleOAuthService`, as RFC 9700 recommends even for server-side clients. Test with real Google test credentials. Done 2026-11-29 in the existing code (P0 row 13 keeps arctic for LINE Login). `googleStart` makes a 43-character verifier; the httpOnly state cookie carries it (`<state>.<c|s>.<verifier>.<next>`, `google.ts`), Google gets only `code_challenge` with `S256`, and the callback sends `code_verifier` with the code. Cookies from before the change no longer parse, so a sign-in that was in flight during the deploy ends with "try again". Unit tests: the RFC 7636 appendix B vector, the cookie round trip and its rejects, the authorize URL (challenge, never the verifier) and the token request. Not tested against Google yet: that needs test credentials, and it's the existing M6 item "Google sign-in tested with real credentials".
- [ ] **Rate limits behind the proxy**: confirm `X-Forwarded-For` reaches the API through the Next rewrite in staging so throttling is per visitor (the API sets `trust proxy` to 1; behind a platform load balancer it may need 2). Needs staging (5.6).
- [x] **Per-user limit on booking creation** (split from the item above). Done 2026-11-29: `@UserRateLimit` (`src/common/user-rate-limit.ts`) on `POST /bookings`, 10 requests per account per 10 minutes, then 429 `RATE_LIMITED` with `Retry-After`. The global `ThrottlerGuard` runs before `JwtAuthGuard` and can't see the user, so this is a route guard (Nest runs those after the global ones) counting in the throttler's own storage. Keyed by account because condos and offices share IPs; retries with the same `Idempotency-Key` count too. Library check: `@nestjs/throttler` is already the library, and its per-route `getTracker` runs before auth; the guard is about 30 lines on its storage. Checked through the web rewrite: ten requests pass, the eleventh is 429 with `Retry-After: 600`. The storage is in memory, so the limit is per API instance (platform item below). Not done: a cap on how many requests or holds a guest can have open at once, against hoarding dates; that's a product decision.
- [x] **Deleted accounts**: migrate the `users_email_or_phone` check to allow deleted users with neither email nor phone, and stop writing `deleted+<id>@hongwang.invalid`. Move the "pause listings on account deletion" write into `ListingsService`. Done 2026-11-27. The check now also accepts `deleted_at is not null` (migration 0006). Migration 0007 clears the old placeholder addresses. `deleteAccount` sets email and phone to null, and calls `ListingsService.removeAllForHost` inside its transaction (UsersModule imports ListingsModule). DB tests in `test/account-deletion.e2e-spec.ts`: a deleted host has neither contact, their listings are down and their sessions revoked; an active user with neither contact is still refused.
- [x] **Listing area**: moving the map pin currently overwrites a host-typed `area`; only auto-fill when the host hasn't set one. Done 2026-11-27. The overwrite happened for any save that sent the pin without `area`. Separately, the editor's field started from the display fallback ("Bangkok" or the subdistrict), so the pin never filled a new listing's area. Now `buildListingPatch` fills the area from the pin only when the listing has none: nothing stored, or an empty `area` in the same save. The editor edits the new `HostListingDto.storedArea` (empty when unset) with a hint that an empty field uses the pin's neighbourhood. Checked through the web rewrite: a typed area survives a pin move, and a cleared one is filled from the pin.
- [x] **Log skipped emails**: when the user's preferences turn an email off, `EmailProcessor` returns `skipped` without writing to `email_log`, so the log can't show it. Add `skipped` to the `email_status` enum (generated migration) and record the row with its reason. Nothing is skipped today (every booking email's channel is locked), but reminder and marketing mail will be. Done 2026-11-27 (migration 0004): `EmailLogRepository.recordSkipped` writes one `skipped` row per job, with the reason in `error`. A failed write is logged and the job still counts as skipped.
- [x] **Index `email_log.job_id`**: `EmailLogRepository.start` looks up the job's row by `job_id` and `created_at` on every run, and only `user_id` is indexed. Add an index on `(job_id, created_at)` in `schema/users.ts` and generate the migration. Done 2026-11-27 (migration 0005): `email_log_job_idx`, partial on `job_id is not null`.

### 5.3 Payments
- [x] Run checkout with real Stripe **test** keys: card (4242…), 3-D Secure test card, and PromptPay; forward webhooks with `stripe listen`. Done 2026-11-27 in the browser against `pnpm dev`, with Stripe Elements in a sandbox and `stripe listen --events payment_intent.succeeded,payment_intent.payment_failed,charge.refunded` (CLI 1.55 requires the event list). Card 4242, the 3-D Secure card 4000 0025 0000 3155 (test challenge approved) and PromptPay ("Simulate scan", then "Authorize test payment") were each confirmed by `payment_intent.succeeded`: booking `confirmed`, payment `succeeded` with the card's last4 or method `promptpay`. Cancelling the two card bookings refunded ฿2,970 each through Stripe, and `charge.refunded` synced them. The PromptPay refund failed (next item).
- [x] **PromptPay refunds.** Stripe refunds PromptPay asynchronously, by emailing the guest for their bank account. In the sandbox it refused: the account email isn't verified, so Stripe can't send that email. That's a Stripe account setting, not code: verify the email in the Dashboard, and until the account application is submitted Stripe can only email that one address. Code fixed 2026-11-27: (1) a Stripe refusal in `RefundsService.refund` is now 502 `REFUND_FAILED` with a clear message, logged with the booking and PaymentIntent, and the cancellation rolls back (it was a generic 500). Checked live: cancelling the PromptPay booking BK-QCSEMX now returns that 502, and it stays confirmed until the account can send the refund email. (2) `refund.failed` is handled: the webhook re-reads the charge so the payment shows what was really refunded, and logs an error to follow up by hand. Checked live with the refund-fails test card 4000 0000 0000 5126: after the cancellation the payment showed refunded, then Stripe sent `refund.failed` about four minutes later, the API answered 200, and the payment went back to `succeeded` with 0 refunded. The booking (BK-JH9L5G) still says ฿2,970 was refunded, which is the gap below. Forward `refund.failed` too: `apps/api/.env.example` has the full `stripe listen` command, and a staging webhook endpoint needs the same four events. Still open: nothing tells the guest or an admin about a failed refund yet (M3 admin console, platform alerts).
- [x] Decide what "Mobile banking" maps to in Thailand (currently treated as card) or hide it. Decided 2026-11-29: hidden. Stripe has no Thai mobile-banking method (its Thai methods are cards and PromptPay; TrueMoney is for US accounts only), and banking apps pay through PromptPay QR anyway. Checkout offers card and PromptPay (`CHECKOUT_PAYMENT_METHODS` in `@hongwang/shared`), `POST /payments/intent` refuses `mobile_banking` with 400, and the account page says "card or PromptPay QR (from any Thai banking app)". The value stays in the `payment_method` DB enum (dropping a Postgres enum value means rebuilding the type) and keeps its label for any old row. This departs from design A3, which shows three options.
- [x] Add a `booking-payment-refunded-late` email for money that arrives after the hold expired (today it is only logged). Done 2026-11-27: new template in `@hongwang/shared` (`EMAIL_TEMPLATES` + `EmailTemplateData`) and `notifications/templates/booking-payment-refunded-late.ts`. `PaymentsService.confirmPayment` sends it through `BookingEmails.refundedLate` after a late payment is refunded (not when nothing could be refunded). Unit tests cover both cases; the template tests render its sample.
- [x] Webhook replay test: the same event twice changes nothing (`stripe_events`). Done 2026-11-27: `test/stripe-webhook.e2e-spec.ts`. The real Stripe SDK checks the signatures (`generateTestHeaderString`), and nothing calls Stripe. The same `payment_intent.succeeded` delivered twice, one after the other and also both at once, gives one confirmation, one payment row, one booking event and one set of confirmation emails; a forged signature changes nothing. `createBookingTestApp` takes `{ stripe }` for this.

### 5.4 Tests
- [x] DB e2e tests for search (bbox, dates, filters, sort), availability, saved, host calendar blocks (409 path) and special prices. Done 2026-11-27: `test/listings-search.e2e-spec.ts` (10 tests). It covers the map box and places, held, blocked and back-to-back nights, every filter, sorting and the cursor, special prices in stay totals and availability, saved rooms with dates, the 409 with the booked nights, and owner-only calendar edits.
- [x] Auth e2e: register, login, refresh rotation, refresh-token reuse, logout, password reset. Done 2026-11-27: `test/auth.e2e-spec.ts` (6 tests) through `AuthService` with the real sessions and tokens. A racing tab inside the grace window is only `stale`; reuse after it revokes the session. The reset link works once and signs out everywhere.
- [x] Web unit tests (Vitest + Testing Library) for pure UI logic: the range calendar click logic (`components/search/range.ts`), search URL params, money formatting. Done 2026-11-27 with Vitest only (`apps/web/vitest.config.ts`, `*.test.ts` next to the code, 20 tests): the logic is pure, so Testing Library isn't needed yet. `pnpm test` (and CI) runs them.
- [x] Playwright golden paths against seeded data: guest search → reserve → simulated pay → trip; host approve request → guest pays; host block dates. Done 2026-11-27: `apps/web/e2e/` and `playwright.config.ts`, run with `pnpm --filter @hongwang/web test:e2e` against a running, seeded app (`E2E_BASE_URL` for staging). A setup project signs each account in once (login allows 10 a minute per IP). Each path picks free dates 4 to 10 months out and undoes its booking or blocks in a `finally`, so runs repeat on the same data: 3 runs in a row passed against `pnpm dev`. Locally it drives the installed Chrome. Not in CI yet: that needs the app, Postgres and Redis running in the job, plus `playwright install chromium`; staging (5.6) is the first place it runs automatically.

### 5.5 Data
- [x] Seed real sample photos (5+ per listing) so listing pages, cards and the editor's photo step look like the design. Done 2026-11-29: 30 photos from Unsplash (Unsplash License; 6 each of bedrooms, living areas, kitchens, bathrooms and views; 1600 px JPEGs, 7.8 MB) in `apps/api/src/database/seed-photos/`, credited in its `CREDITS.md`. `seed-photos.ts` picks five per published listing, cover first (the living area, or the bedroom for a private room), with a view that suits it: a garden for houses, the river by the water, the pool when it has one. The seed writes them through `StorageService.put` (new; local disk or the bucket) and first deletes the photo files of the database it's about to reset. The draft listing has none, so the editor's empty photo step still shows. 80 photos; the seeded listings' editors show all sections done. Showing them locally found a Next 16 change: its image optimizer refuses images from private addresses such as `localhost:4000`, so locally uploaded photos never showed through `next/image`. `next.config.ts` sets `images.dangerouslyAllowLocalIP` in development only.
- [x] Add a few listings outside Ari so search across Bangkok places looks populated. Done 2026-11-27: eight more seed listings (Thong Lo, Asok, Silom, Sathorn, Old Town, Chatuchak, Ekkamai, Riverside), 17 in all. Checked by seeding the test database; run `pnpm db:seed` to get them locally (it resets the dev data).

### 5.6 Staging deployment
Deferred (2026-11-28) until the hosting provider is chosen (section 14); development continues with
M0's other items and M1 meanwhile. M0 isn't done until this section is.
- [ ] Environments: `staging` now (deployed from `dev`), `production` at launch (deployed from `main`). Separate Stripe test/live keys, buckets and databases.
- [ ] Deploy web, API and worker (see section 12), run `pnpm db:migrate` as a release step, never on boot.
- [ ] Stripe webhook endpoint, R2 bucket with a public CDN domain, transactional email provider (SMTP), secrets in the host's secret store. Set the web app's `STORAGE_ORIGINS` to the R2 endpoint and the public photo domain, or the CSP blocks photos and uploads.
- [ ] Photo storage on R2: `STORAGE_DRIVER=s3` and every `S3_*` value (the API refuses to start in production without them), and a bucket CORS rule allowing `PUT` with the `Content-Type` header from the site's origin, because the browser uploads straight to the bucket. Development never exercises this path, so test a photo upload on staging first.
- [ ] Smoke test on staging: the three Playwright golden paths (`E2E_BASE_URL=https://... pnpm --filter @hongwang/web test:e2e`).

**Done when:** CI is green on `main`, staging runs all golden paths with Stripe test mode, and the
security items above are closed.

---

## 6. M1 — Inbox with contact masking (B3)

**Goal:** guests and hosts talk through Hongwang. Phone numbers, emails, LINE IDs and links are
hidden until a booking is confirmed (design B3: "Contact details hidden until the booking is
confirmed"). This unblocks every "Message host/guest" button.

**Data**
- `message_threads`: listing_id, guest_id, host_id, booking_id (nullable), last_message_at, guest_last_read_at, host_last_read_at; unique (listing_id, guest_id).
- `messages`: thread_id, sender_id, body (original), body_masked, has_masked_contact, created_at, reported_at.

**Contact masking**
- A pure `maskContacts(text)` in `packages/shared`: Thai and international phone numbers, emails, LINE IDs ("line: xxx", "@xxx", line.me links), other URLs. Unit-test it heavily, with Thai text.
- The recipient sees `body_masked` until the thread's booking is `confirmed`; the sender sees a hint when something was masked. Admins see the original only inside a dispute.
- Reuse the same detector for listing moderation flags (M3).

**API**: `GET /threads`, `POST /threads` (from a listing or booking), `GET /threads/:id/messages` (cursor), `POST /threads/:id/messages`, `POST /threads/:id/read`, `POST /threads/:id/report`. CASL: thread participants only; admin read in disputes.

**Real time**: start with polling (TanStack Query `refetchInterval`, 5–10 s while the thread is open), then move to Server-Sent Events from the API with Redis pub/sub so it works across API instances.

**Notifications**: a `new-message` email, debounced with a delayed job (one email per thread per 10 minutes) and respecting the `messages` preference. Unread count in the header nav ("Inbox 3" in the design).

**Web**: `/inbox` and `/inbox/[threadId]` (B3): thread list with search, conversation, composer with mask hint, booking context card with its call to action. Wire "Message host/guest" on checkout, trip detail, host dashboard and reservation pages.

**Done when:** a guest can message before booking, can't leak a phone number before confirmation, sees it after, and the host gets an email.

**Status (2026-11-29, branch `feat/m1-inbox`): built, with real time from the start.** All four "done when" points were checked in the browser and over HTTP.
- [x] **Contact masking** in `@hongwang/shared/mask` (its own entry, like `/phone`, so the metadata stays out of page bundles). It uses libphonenumber-js `findPhoneNumbersInText` for phone numbers (only ones written with a leading 0 or +, so dates and counts stay) and linkify-it (MIT, markdown-it's linkifier, 6.1) for links and emails. Custom rules cover only LINE / Instagram / Facebook / WhatsApp IDs after a keyword (Latin or Thai), bare @handles, and digits split by spaces. Thai digits count. 28 tests, including Thai sentences and ordinary text that must stay (prices, times, dates, booking refs, "in line with"). Spelled-out numbers still get through.
- [x] **Who sees what.** Both sides see `[hidden]` until a booking for the listing and guest has been confirmed (`confirmed_at` set, never cleared), then both see the original. That follows design B3, where the sender's own bubble shows `[hidden]` too, rather than the "sender sees the original" idea above.
- [x] **Data** (migration 0008). `message_threads` keeps one row per listing and guest, with read times, "last emailed" times and a thread-level report (`reported_at`, `reported_by_id`, `report_reason`); `messages` has `body`, `body_masked` and `has_masked_contact`. Changes from the plan above: no `booking_id` column (the context booking and the unlock are read from `bookings` for the same listing and guest, with the new `bookings_listing_guest_idx`), and reports are per thread, not per message, because the design's Report button sits on the thread.
- [x] **API**: the routes above in `src/modules/messages/` (contract `packages/shared/src/schemas/messages.ts`). CASL `Thread`: its guest and host. Admins can't read other people's threads until disputes exist (M3/M4). Threads nobody wrote in stay out of the list but load by id. Limits per account: 30 messages a minute and 30 new threads an hour. Messages to a deleted account are refused (409).
- [x] **Real time** (decision 2026-11-29: server-sent events, not WebSockets or a hosted service). `GET /threads/events` streams `ready`, `message` and `read` events (thread ids only; the client refetches through the normal endpoints, so masking and permissions apply), plus a ping every 25 s. Redis pub/sub (`ioredis`, pinned to BullMQ's 5.x) carries events between API instances. The stream re-checks the session every 60 s and ends on shutdown; found while testing, an open stream otherwise blocked the restart. The web opens one stream per visible tab (`lib/live/inbox-live.tsx`), refetches on each event, reconnects with backoff after refreshing the session, and polls only while disconnected. Measured through the `/api` rewrite: an event reached the other browser 37 ms after the send.
- [x] **Email**: `new-message` template (preference `messages`), sent by the worker (`message-notifications.processor.ts`). It's delayed 2 minutes and skipped if the messages were read by then. At most one goes out per thread and recipient every 10 minutes: inside the window the job reschedules itself for the window's end, and an email that already covered the latest message isn't repeated. The preview is masked like the recipient's view. Checked: Mia's email reached Mailpit exactly 2 minutes after Ploy's message.
- [x] **Web**: `/inbox` and `/inbox/[threadId]` in their own `(inbox)` layout, filling the screen under the header so the message box stays in view on phones. The thread list has a search box (it filters the loaded threads), unread counts and "You:" previews. The conversation has masked notes, the "Booking confirmed" line at its moment, "Seen", "Load earlier messages", Report (dialog) and a message box (Ctrl/Cmd+Enter sends; plain Enter is a new line, which keeps Thai input safe). The booking card is a third column on wide screens and a strip under the header otherwise. Inbox (with the unread count) is in both headers and the account menu. "Message …" buttons are on the listing page (not in design A2, but needed to ask before booking; hidden from the host), trip detail, checkout once paid, the host reservation and the host's request cards.
- [x] **Seed**: four conversations, including a masked number on an unconfirmed booking and a LINE ID shown on a confirmed one.
- [x] **Tests**: 9 DB tests (`test/messages.e2e-spec.ts`: one thread per listing, participants only, masking until confirmation, unread and read, paging, events and email jobs, the email worker's rules), unit tests for the event bus, the stream and the mappers, and web tests for the inbox helpers. Checked in the browser at 1440 px, 800 px and phone width.
- [ ] Not done: server-side message search, typing indicators, attachments, the design's "Hongwang support" thread (needs the admin console), admins reading threads in disputes (M3/M4), and LINE or push notifications (M6).
- Note: the two paying Playwright golden paths expected simulated payments, so with Stripe test keys in `apps/api/.env` they failed at "Payment received" (seen 2026-11-29). Fixed on `feat/m2-reviews`: `payAtCheckout` (`apps/web/e2e/helpers.ts`) fills Stripe's 4242 card when the Stripe form shows. In Stripe mode the booking only confirms through the webhook, so `stripe listen` must be running with the secret in `.env`. Checked only up to Stripe accepting the card: the listener started for the test had a different signing secret than `.env`, so the API refused its webhooks (400).

---

## 7. M2 — Double-blind reviews (B4)

**Goal:** after a completed stay, guest and host review each other. Neither sees the other's
review until both have submitted or the window closes (design B4).

**Data**: `reviews`: booking_id, author_id, subject_id, author_role (guest|host), rating (1–5), category ratings jsonb (cleanliness, accuracy, communication, location, check-in, value), public_text, private_note, submitted_at, published_at, hidden_at, hidden_by. Unique (booking_id, author_role).

**Rules**
- The window opens when the booking becomes `completed` and closes 14 days after check-out.
- Publish both when the second is submitted, or at window close (delayed BullMQ job at close). After publish, no edits.
- On publish, recompute `listings.rating_avg` / `review_count` in the same transaction, and keep guest ratings for hosts to see on requests ("★ 4.9 from 3 hosts").
- Admins can hide a review (audit-logged).

**API**: `GET /bookings/:id/review` (my draft and status), `PUT /bookings/:id/review`, `POST /bookings/:id/review/submit`, `GET /listings/:id/reviews` (cursor), admin hide.

**Emails**: review reminder when the window opens and 3 days before it closes; "your review is live".

**Web**: `/trips/[bookingId]/review` (B4) for guests; the host equivalent from the reservation page; real reviews on the listing page (A2) replacing the summary-only section; "Write a review" actions in Trips.

**Done when:** both sides can review, nothing leaks early, ratings on cards update, and the window job publishes on time.

**Status (2026-12-06, branch `feat/m2-reviews`): built.** All four "done when" points were checked: in DB tests, and in the browser for both sides.
- [x] **Rules** in `@hongwang/shared` (`reviews.ts`). The window runs 14 days after check-out and closes at midnight Bangkok time; the reminder goes out 3 days before. Guests rate the stay overall plus cleanliness, accuracy, location, communication and value (design B4, which has no "check-in" row). Hosts rate the guest overall plus cleanliness, communication and respect for house rules.
- [x] **Data** (migration 0009). `reviews` stores the rating, a category jsonb, public text, private note, `submitted_at`, `published_at` and `hidden_*`. It's unique per booking and side, with a check that only a submitted review is published.
- [x] **API** (`src/modules/reviews/`, contract `schemas/reviews.ts`).
  - Get, save a draft, and submit. Drafts can be saved until submitted; a submitted review is edited by submitting again (design B4's "Edit review"), until it's published.
  - Submitting locks the booking row, so two sides submitting at once still publish both, once.
  - Publishing recomputes the listing's rating and count in the same transaction.
  - `GET /listings/:id/reviews` returns cursor pages plus category averages, and never private notes.
  - Admins hide a review with `POST /reviews/:id/hide` (CASL `moderate` `Review`), which recomputes the rating. The audit log comes with M3.
- [x] **Booking response**: `review` (last day, open, my status, whether the other side has submitted) for completed stays. Host viewers also get `guestRating`, the average from published host reviews and the number of distinct hosts ("★ 5.0 from 3 hosts").
- [x] **Jobs and email.** Completing a stay schedules `review-opened` (ask both sides), `review-reminder` (3 days before the close, to whoever hasn't submitted) and `review-close` (publish what was submitted). A 10-minute sweep publishes any close that was missed. The `review-reminder` email follows the `reminders` preference; `review-published` goes to both sides. Checked: both publications emailed both people (Mailpit).
- [x] **Web.**
  - `/trips/[bookingId]/review` (guest, B4) and `/host/reservations/[id]/review` (host), sharing one view: star rows with `aria-pressed`, public and private text, Submit / Save for later, the "Thanks, your review is saved" card with Edit review, and both reviews with their private notes once published.
  - On the listing page, real review cards (A2) with category averages and "Show all N reviews"; this replaces "Written reviews are coming soon".
  - "Write a review" / "Finish your review" / "Edit review" on trip cards, the trip page and the host reservation.
  - The guest's rating on host request cards and reservations.
  - Star colours are the new `star` / `star-line` tokens.
- [x] **Seed**: past stays with published reviews for every listing, so ratings come from real reviews, plus two open windows (Daniel's riverside stay; Hana, who has already reviewed Ploy's Thong Lo flat). Seed booking refs are now unique past 32 bookings.
- [x] **Tests**:
  - 7 DB tests (`test/reviews.e2e-spec.ts`): opening rules, double-blind publish, drafts and edits, the close and the sweep, concurrent submits, listing pages and hiding, and the booking summary.
  - Unit tests for scheduling on completion, the shared window rules and the web review wording.
  - Checked in the browser, for both sides: validation, submit, edit, the other side submitting (both go live), the listing page updating to "4.75 · 4 reviews", and the reminder email preview.
- [ ] Not done: host reviews of guests aren't shown to other hosts beyond the star rating; review replies; and the admin audit log for hiding (M3).

---

## 8. M3 — Admin console (D1): identity checks, listing moderation, users, audit log

**Goal:** a trust and safety team can verify hosts, review listings and manage users, and every
admin action is recorded. Turn `AUTO_APPROVE_LISTINGS` off in production after this.

**Identity checks (KYC)**
- Library first: try **Stripe Identity** (hosted document + selfie capture and checks) before building the review below. If it supports Thai ID cards and passports for this account, store only its verification session id and result, and the admin tab shows its outcome instead of raw documents. Otherwise build:
- `kyc_submissions`: user_id, document_type, front_key, back_key, selfie_key, status (pending|approved|rejected), reject_reasons[], note, reviewer_id, timestamps.
- Files go to a **private** bucket prefix and are only readable through short-lived presigned GET URLs issued to admins; delete them 90 days after approval (repeatable job), as the onboarding copy promises.
- Host onboarding step 2 (C1) uploads real files instead of the current stub.
- Approve → `users.kyc_status = verified`; reject with reasons → host is asked to retake just that photo (email).

**Listing moderation**
- Queue of `in_review` listings with the description diff since the last approval and flags from `maskContacts` (phone numbers, LINE IDs, links) and photo checks.
- Publish (requires host KYC verified) or request changes with a message (stored in `review_note`, emailed to the host).

**Users**: search by name, email or booking ref; suspend/unsuspend (sets `suspended_at`, revokes sessions immediately via the M0 revocation set); view a user's bookings and listings.

**Audit log**: `admin_audit_log` (admin_id, action, target_type, target_id, before/after jsonb, created_at), append-only: a DB trigger rejects UPDATE and DELETE. Every admin endpoint writes one row in the same transaction.

**Web**: `/admin` with tabs Identity checks, Listing reviews, Users, Audit log (D1); admin-only via CASL `manage` and the proxy.

**Ops**: a BullMQ dashboard (Bull Board) mounted under the admin area.

**Done when:** a new host goes through real ID upload → admin approval → listing submitted → admin publishes, with every step in the audit log, and auto-approve is off on staging.

**Status, batch 1 of 2 (2026-12-06, branch `feat/m3-admin`): listing reviews, users, reports and the audit log are built.** Identity checks and the queue dashboard are batch 2. Disputes come with M4.
- [x] **Audit log** (migrations 0010 and 0011). `admin_audit_log` stores the admin, the action (`AUDIT_ACTIONS` in `@hongwang/shared`), the target with its label at the time, before and after jsonb, and a note. A trigger refuses UPDATE and DELETE (TRUNCATE, used only by the test and seed resets, stays possible). Every admin action writes its row with `recordAudit` inside its own transaction; review hiding (M2) now does too.
- [x] **Listing reviews** (`/admin/listings`, D1).
  - The queue holds `in_review` listings, oldest first, marked "Resubmitted" or with "Contact details".
  - The detail shows photos, and the description and house rules with contact details highlighted. That uses the new `findContacts` (`@hongwang/shared/mask`), which gives the ranges `maskContacts` hides.
  - On a resubmission it shows a word diff of the description since the last review (the `diff` library, BSD-3) and the note that was sent. Each review stores `listings.review_snapshot` for this.
  - Checks: contact details, at least 5 photos, host identity, and the price against the area's average.
  - **Publish** requires a verified host identity, as in the design. **Request changes** pre-fills a message when contact details were found, sets the listing to `rejected` (labelled "Changes requested") and emails the host (`listing-changes-requested`).
- [x] **Users** (`/admin/users`).
  - Search by name, email, phone or booking ref, with roles, identity and status, and a details dialog with the person's listings and bookings.
  - **Suspend** needs a reason. It ends every session at once, pauses the person's live listings (they turn them back on after reinstatement) and records the paused listings in the audit row. **Reinstate** clears it.
  - CASL: `moderate` on `User`, and `cannot('moderate', 'User', { role: 'admin' })`, so admins can't suspend admins or themselves.
- [x] **Reports** (`/admin/reports`): conversations reported from the inbox, open first. Admins read the original text, with hidden contact details marked (CASL `moderate` on `Thread`; ordinary `read` stays participants-only). "Mark resolved" needs a note, which is stored on the thread and in the audit log.
- [x] **Console**: `/admin` with sections and counts (`GET /admin/summary`), admin-only. The API checks CASL in every service; the web shell shows a "staff only" page to anyone else.
- [x] **Found while testing: contact masking missed "LINE me: x"**, "line id is x" and similar phrasings, so a seeded host's LINE ID showed unmasked. The keyword pattern now allows a few connecting words before the colon, with tests for those cases and for English like "the line is long". Messages saved before the fix keep their old masked copy; there's no backfill.
- [x] **Seed**: a flagged listing waiting for review (Ploy), a resubmission from a host whose identity check is waiting (Nicha), a reported conversation, a suspended user (Jay) and two audit entries by Fern.
- [x] **Tests**:
  - 7 DB tests (`test/admin.e2e-spec.ts`): admins only; flags, publish blocked and allowed, and the audit row; request changes, the email, and the resubmission diff; suspension ending sessions and pausing listings, with admins off limits; search by name, email and booking ref; reports; and the audit log refusing UPDATE and DELETE.
  - Mask tests for the new phrasings.
  - Checked in the browser as Fern: request changes, publish blocked, reinstate and suspend, resolve a report, the audit log listing each action, and phone width. Non-admins get 403 from every admin endpoint.
- [ ] **Batch 2**: identity checks (try Stripe Identity first, otherwise private uploads with 90-day deletion), host onboarding uploads, Bull Board, then `AUTO_APPROVE_LISTINGS` off on staging. Also still open: alerting admins about failed refunds (5.3) and the design's "Hongwang support" thread.

---

## 9. M4 — Payouts with Stripe Connect, and disputes (C7, D1)

**Goal:** hosts get paid 24 hours after check-in, minus Hongwang's 5% fee and any penalties;
guests can report a problem, which holds the payout until support decides.

**Open decision first:** confirm Stripe Connect supports Thai connected accounts receiving THB to
Thai bank accounts for this platform setup. If not, the fallback is a payout provider with Thai
coverage (for example Omise/Opn) behind the same `PayoutsService` interface.

**Payouts**
- Connect Express onboarding from C1 step 3 and the Earnings page ("Manage on Stripe"); `account.updated` webhook keeps `payouts_enabled` in sync.
- `payouts`: host_id, booking_id, amount, status (scheduled|on_hold|released|paid|failed|reversed), release_at (check-in + 24 h), stripe_transfer_id, paid_at.
- `host_ledger_entries`: payout credits, host fees, cancellation penalties (deducted from the next payout, design C6), adjustments. The balance is the sum, never a mutable column.
- Create the payout when a booking is confirmed; a delayed job at `release_at` creates the transfer (separate charges and transfers, `transfer_group` = booking ref), skipped while a dispute is open; cancellation reverses or cancels it.

**Disputes**
- `disputes`: booking_id, opened_by, reason, description, evidence keys, status (open|decided), decision (none|partial|full refund), refund_amount, note to both parties, decided_by.
- Guest "Report a problem" within 24 h of check-in (B2) opens a dispute and puts the payout on hold; the admin Disputes tab (D1) shows the message thread (M1) and evidence and decides; the decision runs a forced refund through `PaymentsService` and releases the remaining payout. Audit-logged.

**Web**: Earnings (C7): summary tiles, Upcoming/Paid tabs, payout account card, CSV export; the 2026 tax statement PDF can follow in M6.

**Done when:** in Stripe test mode a confirmed stay produces a transfer to a test connected account 24 h after check-in (time-travel in tests), and a dispute holds it until an admin decides.

---

## 10. M5 — Monthly stays (differentiator)

**Goal:** "How Bangkok rentals actually work": stays by the month on the same `daterange` model,
with recurring rent invoices and utilities billed per meter unit.

**Design first:** there are no boards for this yet. Design the listing editor's monthly section,
the monthly search toggle and card price, the guest's invoices page and the host's meter-reading
form before building.

**Data**
- Listing: monthly_enabled, monthly_price, deposit_amount, min_months, notice_days, electricity_rate (satang per kWh), water_rate (satang per m³).
- Bookings: `stay_type` (nightly|monthly). Monthly bookings use the same exclusion constraint, so nightly and monthly guests can never overlap.
- `invoices`: booking_id, period_start, period_end, rent, electricity_units, water_units, utilities_amount, total, due_at, status (draft|issued|paid|overdue|void), payment_intent_id.
- `meter_readings`: booking_id, kind (electricity|water), reading, read_at, photo_key.

**Flows**
- Checkout charges the first month and the deposit.
- A BullMQ repeatable job per booking issues each month's invoice: rent at the start of the period, utilities once the host enters meter readings (units = this reading − last reading).
- The guest pays an invoice by card or PromptPay; reminders at due date, and overdue status after a grace period.
- Move-out: notice period, final meter reading, deposit refund minus agreed deductions.

**Done when:** a 3-month stay generates three rent invoices and two utility invoices from meter readings, all payable in Stripe test mode.

---

## 11. M6 — Product polish backlog

Pick these up any time after M1; each is independent.

- [ ] **Change dates** (B2 "Ask to change dates"): alteration requests the host approves, re-pricing and charging or refunding the difference; must re-check the exclusion constraint.
- [ ] **Special offers** (C6 "Send special offer"): host proposes a price for a requested stay.
- [ ] **Receipts PDF** (B2): rendered by the worker, stored privately, emailed and downloadable.
- [ ] **Data export** (B6 "Request download"): worker zips bookings, messages and reviews and emails a link within 48 h.
- [ ] **Price-drop alerts** for saved rooms (B5): daily job comparing prices for the saved dates; respects the `price_drops` preference.
- [ ] **Thai language**: i18n with locale routing; `users.locale` already exists; Thai copy for emails.
- [ ] **Currency estimates** in USD/SGD (display only; payment stays in THB).
- [ ] **LINE notifications** via the LINE Messaging API (preference channel already stored) and **web push**.
- [ ] **SMS provider** for phone codes (Twilio or a Thai provider) behind the existing `SmsService`.
- [ ] **Google sign-in** tested with real credentials.
- [ ] **Compact search pill** in the header on the listing page (A2).
- [ ] **Host response rate** ("Usually replies within an hour") once messaging exists.

---

## 12. Platform track (ongoing)

**Deployment target (recommendation, decide in M0)**
- Web: Vercel. API and worker: one container image, two processes, on Fly.io, Railway or Render.
- Postgres: a managed provider with PostGIS and btree_gist (Neon, Supabase, Crunchy Bridge or RDS).
- Redis: a regular Redis instance (BullMQ polls heavily, so per-command-billed serverless Redis gets expensive).
- Object storage: Cloudflare R2 (whiteboard), public CDN domain for listing photos, private bucket for KYC.
- Email: a transactional provider over SMTP (Postmark, Resend or SES).
- Keep web and API on one site (the `/api` rewrite) so session cookies stay first-party.

**Observability**
- [ ] Error tracking (for example Sentry) in web, API and worker.
- [ ] Health checks for DB and Redis; alert on failed jobs, webhook failures and email bounces.
- [ ] Request ids from pino through to the web app's error pages.

**Performance**
- [ ] `EXPLAIN ANALYZE` the search query with 10k+ listings; tune GIST and partial indexes.
- [ ] Cache popular searches and places in Redis (whiteboard: "Redis: cache + BullMQ").
- [ ] Throttler storage in Redis (for example `@nest-lab/throttler-storage-redis`) before running more than one API instance: the per-IP and per-user limits are counted per process today.
- [ ] Image pipeline: resized variants and a CDN in front of R2.

**Security and compliance**
- [ ] Dependency audit in CI; secrets rotation plan.
- [ ] Thailand PDPA: consent records, data export (M6) and deletion flows, a retention policy for KYC files and receipts (7 years for tax, per B6 copy).
- [ ] Backups and a tested restore for Postgres.

---

## 13. Known issues from the foundation build

| Issue | Impact | Fix | Milestone |
|---|---|---|---|
| Access token valid up to 15 min after its session is revoked | Signed-out devices keep working briefly | Guard checks the session row on every request (5.2) | M0 |
| `POST /bookings` can commit then fail on the read | Guest sees an error while dates are held | Idempotency key + safe retry (5.2, done) | M0 |
| Deleted users keep a placeholder email | Constraint workaround | Relax the check constraint for deleted users (5.2, done) | M0 |
| No email for a payment refunded because it arrived late | Guest isn't told | New template (5.3, done) | M0 |
| Emails skipped by preferences aren't logged | Harder to debug | Add `skipped` to `email_status` (5.2, done) | M0 |
| `email_log.job_id` has no index | Slow lookups at scale | Add index (5.2, done) | M0 |
| Moving the map pin overwrites a typed `area` | Host's text lost | Only auto-fill when empty (5.2, done) | M0 |
| Calendar drag-select works with a mouse only | Touch users select one night at a time | Pointer events | M6 |
| Web app has no test runner | UI logic untested | Vitest + Playwright (5.4, done) | M0 |
| Seed listings have no photos | Pages look empty; can't resubmit seeded listings | Seed sample photos (5.5, done) | M0 |

---

## 14. Open decisions

- Payout provider for Thailand (Stripe Connect vs. a local provider) — before M4.
- Hosting providers — deferred 2026-11-28; 5.6 waits on it. Candidates discussed: Vercel (web) +
  Railway (API, worker, Redis) + Neon (Postgres) + R2 + Resend, all in Singapore, the cheapest and
  simplest; or AWS (ECS Fargate behind one ALB, RDS, ElastiCache, S3 or R2, SES, defined in CDK),
  about $60–100 a month and stronger for a portfolio. Either way: Singapore for staging, check
  Bangkok's (`ap-southeast-7`) service list before production, and no NAT gateway.
- Real-time transport for chat: decided 2026-11-29, server-sent events with Redis pub/sub (M1 status above). Polling remains only as the fallback while disconnected.
- Review window length: decided 2026-12-06, 14 days after check-out, closing at midnight Bangkok time (M2 status above).
- Monthly stays: deposit rules, notice period, utility rates, invoice timing — before M5, with designs.
