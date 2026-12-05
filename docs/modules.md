# Modules: ownership and status

Each module is a vertical slice: its NestJS module, its web routes and components, and its part of
the shared contract in `packages/shared/src/schemas/<module>.ts`.

| Module | API (`apps/api/src/modules`) | Web routes (`apps/web/src/app`) | Design boards | Status |
|---|---|---|---|---|
| **Auth & Accounts** | `auth/`, `users/` | `(auth)/login`, `(auth)/reset-password`, `(auth)/verify-email`, `(guest)/account`, `src/proxy.ts` | A4, B6 | MVP: built, unit-tested; not yet run against a database |
| **Listings & Search** | `listings/`, `search/`, `saved/` | `(guest)/page.tsx` (= search), `(guest)/search`, `(guest)/rooms/[id]`, `(guest)/saved` | A1, A2, B5 | MVP: built, unit-tested; not yet run against a database |
| **Bookings & Payments** | `bookings/`, `payments/` | `(checkout)/checkout/[bookingId]`, `(guest)/trips`, `(guest)/trips/[bookingId]`, `components/booking/*` | A3, B1, B2 (+ A2 reserve card) | MVP: built, unit-tested; not yet run against a database |
| **Host Dashboard** | `host/` | `host/(main)/*`, `host/(focused)/*` | C1–C6 | MVP: built, unit-tested; not yet run against a database |
| **Notifications & Workers** | `notifications/`, worker wiring | `components/account/notification-preferences.tsx` | B6 (notifications table) | MVP: built, unit-tested; not yet run against a database |
| **Messages** (inbox with contact masking) | `messages/` | `(inbox)/inbox`, `(inbox)/inbox/[threadId]`, `components/inbox/*`, `lib/live/inbox-live.tsx` | B3 | M1: built 2026-11-29; real time over SSE; unit and DB tests; checked in the browser |
| **Reviews** (double-blind) | `reviews/` | `(guest)/trips/[bookingId]/review`, `host/(main)/reservations/[id]/review`, `components/reviews/*` | B4 (+ A2 reviews) | M2: built 2026-12-06; unit and DB tests; checked in the browser |
| Earnings and payouts (Connect) | `payouts/` | `host/(main)/earnings` | C7 | Phase 2 |
| **Admin** console (moderation, users, reports, audit; KYC next) | `admin/` | `admin/*`, `components/admin/*` | D1 | M3 batch 1 built 2026-12-06 (listing reviews, users, reports, audit log); identity checks are batch 2 |
| Monthly stays | `bookings/` + `billing/` | — | — | Differentiator |

## Cross-module seams (keep these stable)

- `BookingReadService.findDtos / findDto` (bookings) is used by the host module.
- `NotificationsService.sendEmail(EmailJob)` (notifications) is used by auth and bookings.
- `<ReserveCard listing initialCheckIn initialCheckOut initialGuests />`
  (`apps/web/src/components/booking/reserve-card.tsx`, bookings) is rendered on the listing page (listings).
- `<NotificationPreferences />` (`apps/web/src/components/account/notification-preferences.tsx`,
  notifications) is rendered on the account page (auth).
- `useSession()` (`apps/web/src/lib/auth/session.ts`) is used by every header.
- Queue names and job payloads: `packages/shared/src/queues.ts`.
- `<MessageButton target name />` (`apps/web/src/components/inbox/message-button.tsx`, messages) is
  rendered on the listing page (listings), trip detail and checkout (bookings), and the host's
  reservation and request cards (host).
- `useUnreadCount()` (`apps/web/src/lib/queries/messages.ts`) feeds the Inbox badge in both headers;
  `<InboxLiveProvider>` (`apps/web/src/lib/live/inbox-live.tsx`) is mounted once in `app/providers.tsx`.
- `maskContacts(text)` and `findContacts(text)` (`@hongwang/shared/mask`) serve the inbox and the admin listing review.
- `recordAudit(tx, adminId, entry)` (`apps/api/src/modules/admin/audit.ts`) is called by every admin action, including review hiding (reviews).
- `ListingsService.sendPublishedEmail` (listings) is reused when an admin publishes a listing.
- `bookingReviewSummary` (`apps/api/src/modules/reviews/reviews-core.ts`, reviews) fills `BookingDto.review` in
  `BookingReadService` (bookings); `BookingLifecycleService.completeStay` (bookings) enqueues the review
  window jobs on `QUEUES.reviews`.
