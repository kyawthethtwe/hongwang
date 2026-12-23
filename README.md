# Hongwang

A room-rental platform for Bangkok. Guests search rooms near BTS and MRT stations on a map, book by
the night or by the month, and pay with Stripe. Hosts run their rooms from a dashboard, and admins
review listings, IDs, payouts and disputes.

This is a portfolio project: Stripe runs in test mode only, so no real money moves.

Hongwang (ห้องว่าง) means "a room is free". It's the sign outside buildings all over Bangkok, so every
room here carries one, and it turns over to เต็ม, "full", when someone books.

![Home page with a blue ห้องว่าง sign that says 15 rooms are free tonight](.github/images/home.webp)

## What it does

**Guests**
- Search by dates, price, room type and nearby stations, in a list and on a map
- Browse each area on its own page, with its station, prices and rooms free tonight
- Book instantly, or send a request that the host answers within 24 hours
- Pay by card or PromptPay, with a PDF receipt for every payment
- Message the host, save rooms and get an email when one gets cheaper, and leave a review
- Report a problem with a stay, and download all their data as a ZIP

**Monthly stays**
- Search by move-in day and length, then pay the first month and the deposit
- Rent by saved card or by pay link, with notices, a reminder, and an end to stays that go unpaid
- Leave early, stay longer, and settle the deposit with damage photos at move-out

**Hosts**
- Create listings with photos, prices by day, blocked dates and monthly terms
- Approve, decline or answer a request with a special offer
- Calendar, earnings, payouts and a CSV export

**Admins**
- Review listings and ID documents, handle reports and disputes, and send payouts
- An audit log that can't be edited

## Screens

| | |
|---|---|
| ![Search results with free signs, prices and a map](.github/images/search.webp) **Search** | ![Payment received, and the sign now says booked](.github/images/paid.webp) **Paid: the sign turns to "booked"** |
| ![Room page with photos, host and price](.github/images/room.webp) **Room page** | ![Host dashboard with two requests waiting](.github/images/host-today.webp) **Host dashboard** |
| ![Monthly stay with four rent payments](.github/images/monthly-rent.webp) **A monthly stay and its rent** | ![Chat with a hidden phone number](.github/images/inbox.webp) **Inbox: contact details stay hidden until the booking is confirmed** |
| ![Admin listing review with the changed text marked](.github/images/admin-review.webp) **Admin: reviewing a changed listing** | ![Monthly search with rent, deposit and rates](.github/images/monthly-search.webp) **Searching monthly stays** |

All people, rooms and bookings in the pictures are demo data.

## How it works

- **No double bookings.** A PostgreSQL exclusion constraint stops two bookings from sharing a night in
  the same room, even when two guests book at the same moment. The API turns that into a clear 409.
- **One contract.** Request schemas (Zod), response types, prices, refunds and the booking states live in
  `packages/shared`, and both the API and the web app import them.
- **Payments.** Only Stripe's signed webhook confirms a booking, never the browser. Without Stripe keys, a
  simulated payment runs the same code.
- **Money.** Amounts are whole satang, never decimals. Host payouts come from a ledger that the database
  refuses to change or delete.
- **Rent.** One job runs every five minutes and takes each month's next step. Every step is claimed first,
  so it never runs twice.
- **Accounts.** Sessions use httpOnly cookies. Refresh tokens change on every use, and reusing an old one
  ends the session. Who can do what depends on who owns the listing or booking (CASL).
- **Inbox.** Messages arrive live through server-sent events and Redis.

**One month's rent**

<img src=".github/images/rent-flow.png" alt="Rent notice, card charge or pay link, demand notice, and the end of the stay when it is not paid" width="560">

**Special offers**

![A request, a lower price from the host, 24 hours to accept, then checkout](.github/images/special-offers.png)

## Built with

- **Web:** Next.js 16, React 19, Tailwind CSS 4, TanStack Query, Radix, MapLibre, Stripe Elements
- **API:** NestJS 11, Drizzle ORM, PostgreSQL with PostGIS, BullMQ on Redis, Stripe, CASL, pdfmake
- **Tests:** Jest and Vitest unit tests, database tests on a real PostgreSQL, and Playwright. GitHub Actions
  runs types, lint, tests and builds

Conventions for contributors and agents are in [CLAUDE.md](CLAUDE.md).

## Quick start

Requirements: Node 22, pnpm 11, and either Docker (for `pnpm infra:up`) or Postgres with PostGIS
and Redis installed locally ([Homebrew steps below](#without-docker-homebrew-on-macos)).

```bash
pnpm install
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
pnpm infra:up          # Postgres+PostGIS :5433, Redis :6379, Mailpit :8025 (emails)
pnpm db:migrate
pnpm db:seed           # prints the demo accounts and their password
pnpm dev               # web http://localhost:3000, API http://localhost:4000/api (docs at /api/docs)
pnpm --filter @hongwang/api dev:worker   # BullMQ workers: holds, timeouts, emails
pnpm --filter @hongwang/api db:studio    # opens Postgres Studio at https://local.drizzle.studio
```

Stripe and Google sign-in are optional: without keys, payments are simulated and the Google button is
hidden. To use them, add your test keys to `apps/api/.env`.

Uploaded photos stay on local disk in development (`STORAGE_DRIVER=local`, files in
`apps/api/uploads`); a hosted site uses S3 storage (Supabase or Cloudflare R2), set up as in the storage block of
`apps/api/.env.example`. On Apple Silicon, Docker runs the PostGIS image under emulation, since it's
published for amd64 only.

### Without Docker: Homebrew on macOS

Postgres 18 with PostGIS and Redis run as Homebrew services on their usual ports (Postgres on
:5432, not Docker's :5433, so both setups can coexist). Uploads use local disk here too.

```bash
brew install postgresql@18 postgis redis
brew services start postgresql@18
brew services start redis
createdb hongwang      # as your macOS user, which is a superuser in Homebrew's Postgres
```

Copy `apps/api/.env.example` to `apps/api/.env` and point both database URLs at Homebrew's
Postgres; no password is needed for your own user. The example JWT secrets work for local use.

```bash
DATABASE_URL=postgres://<your-mac-username>@localhost:5432/hongwang
DATABASE_URL_TEST=postgres://<your-mac-username>@localhost:5432/hongwang_test
```

Then the same steps as above, minus `pnpm infra:up`: `pnpm install`, `pnpm db:migrate` (creates the
PostGIS, btree_gist, citext and pg_trgm extensions), `pnpm db:seed`, `pnpm dev`, and the worker. Copying
`apps/web/.env.example` is optional; its values are the defaults. Search engines are kept out until
`SITE_URL` is the public address and `SITE_INDEXING=on`. The first `pnpm --filter @hongwang/api test:e2e`
creates `hongwang_test` and migrates it.

Good to know:
- **No mail catcher** in this setup, so the worker's email jobs fail and retry (harmless). Emails
  can still be previewed at http://localhost:4000/api/notifications/dev/preview.
- **`extension "postgis" is not available`**: PostGIS isn't installed for the Postgres version
  that's running. Check `brew services list` and `psql -d hongwang -c 'select version()'`.
- **`brew install postgis` fails to link `thrift`**: another formula owns those files (`fbthrift`
  did on one machine). Run `brew unlink fbthrift`, install, then `brew unlink thrift && brew link fbthrift`.
- **Running `tsc` or `jest` directly inside a package** needs `pnpm --filter @hongwang/shared build`
  first. The root scripts (`pnpm dev`, `typecheck`, `lint`, `test`) build it for you.

## Layout

```
apps/web        Next.js 16 app (guest, host and admin UI)
apps/api        NestJS 11 modular monolith: src/main.ts (HTTP), src/worker.ts (BullMQ workers), src/combined.ts (both)
packages/shared API contract: zod schemas, DTO types, pricing, booking state machine, queues
```
