/**
 * BullMQ queues shared by the API (producer) and the worker entrypoint (consumer).
 * Producers: inject with @InjectQueue(QUEUES.x). Consumers live in *WorkerModule classes that only
 * apps/api/src/worker.module.ts imports.
 */
export const QUEUES = {
  /** Transactional email. Producer: NotificationsService. Consumer: notifications worker. */
  email: 'email',
  /** Delayed state-machine timeouts. Producer: BookingsService. Consumer: bookings worker. */
  bookingTimeouts: 'booking-timeouts',
  /** "New message" emails. Producer: MessagesService. Consumer: messages worker. */
  messageNotifications: 'message-notifications',
  /** Review window jobs. Producer: bookings worker. Consumer: reviews worker. */
  reviews: 'reviews',
  /** Daily deletion of ID photos 90 days after the decision. Consumer: identity worker. */
  identity: 'identity',
  /** Payout release 24 h after check-in. Producer: Payouts module. Consumer: payouts worker. */
  payouts: 'payouts',
  /** Monthly rent: notices, autopay, demands and ending stays. Consumer: rent worker (a sweep). */
  rent: 'rent',
  /** Daily price-drop check of saved rooms. Consumer: saved worker. */
  priceDrops: 'price-drops',
  /** "Download your data" files. Producer: DataExportsService. Consumer: data export worker. */
  dataExports: 'data-exports',
} as const;
export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export const BOOKING_TIMEOUT_JOBS = {
  /** Fires at hold_expires_at: payment_hold -> expired if still unpaid. */
  expireHold: 'expire-hold',
  /** Fires at request_expires_at: requested -> expired if host hasn't answered. */
  expireRequest: 'expire-request',
  /** Fires after check-out: confirmed -> completed. */
  completeStay: 'complete-stay',
  /** Repeatable safety-net sweep (every minute) for any timeouts a delayed job missed. */
  sweep: 'sweep',
} as const;

export interface BookingTimeoutJob {
  bookingId: string;
}

export const REVIEW_JOBS = {
  /** When the stay completes: ask both sides for a review. */
  opened: 'review-opened',
  /** 3 days before the window closes: remind whoever hasn't submitted. */
  reminder: 'review-reminder',
  /** At the window's close: publish what was submitted. */
  close: 'review-close',
  /** Repeatable safety net for missed closes. */
  sweep: 'review-sweep',
} as const;

export const IDENTITY_JOBS = {
  /** Repeatable (daily): delete ID files 90 days after the decision. */
  retention: 'identity-retention',
} as const;

export const PAYOUT_JOBS = {
  /** Fires at release_at: scheduled -> released (or on_hold during a dispute). */
  release: 'payout-release',
  /** Repeatable safety net for missed releases. */
  sweep: 'payout-sweep',
} as const;

export const RENT_JOBS = {
  /** Repeatable (every 5 minutes): each month's next step (rent.ts nextRentStep), then the move-out deadlines. */
  sweep: 'rent-sweep',
} as const;

export const PRICE_DROP_JOBS = {
  /** Repeatable (daily, 09:00 Bangkok): email guests whose saved rooms got cheaper. */
  check: 'price-drop-check',
} as const;

export const DATA_EXPORT_JOBS = {
  build: 'data-export-build',
  /** Repeatable (hourly): delete files after 7 days. */
  cleanup: 'data-export-cleanup',
} as const;

export interface DataExportJob {
  exportId: string;
}

export interface PayoutJob {
  payoutId: string;
}

export interface ReviewJob {
  bookingId: string;
}

/** Email `recipientId` about unread messages in `threadId`. */
export interface MessageNotificationJob {
  threadId: string;
  recipientId: string;
}

/** Every email the platform sends. Templates live in apps/api/src/modules/notifications/templates. */
export const EMAIL_TEMPLATES = [
  'verify-email',
  'password-reset',
  'welcome',
  'booking-requested-host',
  'booking-request-sent-guest',
  'booking-approved-guest',
  'booking-offer-guest',
  'booking-rejected-guest',
  'booking-expired-guest',
  'booking-confirmed-guest',
  'booking-confirmed-host',
  'booking-cancelled-guest',
  'booking-cancelled-host',
  'booking-payment-refunded-late',
  'listing-published-host',
  'new-message',
  'price-drops',
  'data-export-ready',
  'review-reminder',
  'review-published',
  'listing-changes-requested',
  'identity-approved',
  'identity-rejected',
  'payout-sent',
  'payout-account-changed',
  'payout-problem',
  'dispute-opened',
  'dispute-decided',
  'rent-notice',
  'rent-paid',
  'rent-demand',
  'rent-reminder',
  'stay-ended-unpaid',
  'notice-given',
  'stay-longer-request',
  'stay-longer-answer',
  'deposit-open',
  'deposit-items',
  'deposit-settled',
] as const;
export type EmailTemplate = (typeof EMAIL_TEMPLATES)[number];

/** Fields every booking email gets. Dates preformatted like 'Sat, Dec 12'; names are first names. */
export interface BookingEmailBase {
  /** Recipient's first name */
  firstName: string;
  /** The other party's first name (host for guest emails, guest for host emails) */
  otherName: string;
  listingTitle: string;
  ref: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  guests: number;
  /** Monthly stays: the number of months (emails then talk in months, and a 24-hour pay window). */
  months?: number;
}

/**
 * The `data` each template reads. Senders (auth, bookings, listings) and the renderer
 * (notifications worker) both type against this. Money is preformatted with formatTHB ('฿4,290').
 * URLs are absolute (WEB_ORIGIN + path).
 */
export interface EmailTemplateData {
  'verify-email': {
    firstName: string;
    verifyUrl: string;
    /** Optional, how long the link works, e.g. '24 hours'. Shown as "The link works for 24 hours." */
    expiresIn?: string;
  };
  'password-reset': {
    firstName: string;
    resetUrl: string;
    /** Optional, how long the link works, e.g. '30 minutes'. Shown as "It works for 30 minutes." */
    expiresIn?: string;
  };
  welcome: { firstName: string; exploreUrl: string };
  'booking-requested-host': BookingEmailBase & {
    /** The guest's note to the host, or null */
    message: string | null;
    payout: string;
    /** When the request expires, e.g. 'Fri, Dec 11, 14:02' (Bangkok time) */
    respondBy: string;
    reservationUrl: string;
  };
  'booking-request-sent-guest': BookingEmailBase & { total: string; respondBy: string; tripUrl: string };
  'booking-approved-guest': BookingEmailBase & {
    total: string;
    /** When the payment hold ends, e.g. 'Thu, Dec 10, 14:17' or '14:17' (Bangkok time) */
    payBy: string;
    checkoutUrl: string;
  };
  /** The host offers a lower price. `total` and `oldTotal` are what the guest pays, fees included. */
  'booking-offer-guest': BookingEmailBase & { total: string; oldTotal: string; answerBy: string; tripUrl: string };
  'booking-rejected-guest': BookingEmailBase & { searchUrl: string };
  'booking-expired-guest': BookingEmailBase & { reason: 'request' | 'offer' | 'hold'; listingUrl: string };
  'booking-confirmed-guest': BookingEmailBase & {
    total: string;
    address: string;
    /** Time only, e.g. '14:00'. Shown as "Sat, Dec 12, from 14:00". */
    checkInFrom: string;
    /** Time only, e.g. '11:00'. Shown as "Tue, Dec 15, by 11:00". */
    checkOutBy: string;
    tripUrl: string;
  };
  'booking-confirmed-host': BookingEmailBase & { payout: string; reservationUrl: string };
  'booking-cancelled-guest': BookingEmailBase & {
    cancelledBy: 'guest' | 'host' | 'admin' | 'system';
    /** Amount going back to the guest; '฿0' when nothing is refunded */
    refund: string;
    tripUrl: string;
  };
  'booking-cancelled-host': BookingEmailBase & {
    cancelledBy: 'guest' | 'host' | 'admin' | 'system';
    /** Fee charged to the host when they cancelled, else null */
    penalty: string | null;
    reservationUrl: string;
  };
  /** To the guest when their payment arrived after the booking ended (hold expired, cancelled, declined) and was refunded in full. */
  'booking-payment-refunded-late': BookingEmailBase & {
    /** The refunded amount, e.g. '฿4,290' */
    refund: string;
    listingUrl: string;
  };
  'listing-published-host': { firstName: string; listingTitle: string; listingUrl: string };
  /** `preview` is the latest unread message as the recipient sees it (masked). */
  'new-message': {
    firstName: string;
    senderName: string;
    listingTitle: string;
    preview: string;
    /** Unread messages in the thread, at least 1 */
    unreadCount: number;
    threadUrl: string;
  };
  /** Saved rooms whose nightly price fell by 5% or more, at most once a day. */
  'price-drops': {
    firstName: string;
    rooms: { title: string; area: string; before: string; now: string; url: string }[];
    savedUrl: string;
  };
  /** "Download your data" is ready. `until` is the last day, e.g. 'Wed, Dec 30'. */
  'data-export-ready': { firstName: string; until: string; accountUrl: string };
  'review-reminder': {
    firstName: string;
    otherName: string;
    listingTitle: string;
    /** 'guest' reviews the stay, 'host' reviews the guest */
    role: 'guest' | 'host';
    /** 'opened' when the stay ends, 'closing' 3 days before the last day */
    kind: 'opened' | 'closing';
    /** Last day to review, e.g. 'Tue, Dec 15' */
    lastDay: string;
    reviewUrl: string;
  };
  /** Both reviews (or one, at the window's close) are now visible. */
  'review-published': { firstName: string; otherName: string; listingTitle: string; reviewUrl: string };
  /** An admin sent the listing back; `message` says what to fix. */
  'listing-changes-requested': { firstName: string; listingTitle: string; message: string; editUrl: string };
  'identity-approved': { firstName: string; listingsUrl: string };
  /** `reason` is the host-facing text; `canRetry` is false after a fraud rejection. */
  'identity-rejected': { firstName: string; reason: string; message: string | null; canRetry: boolean; retakeUrl: string };
  /** An admin recorded the bank transfer. `stays` like 'Nok, Dec 11 – 14'. */
  'payout-sent': { firstName: string; amount: string; bankName: string; last4: string; reference: string; stays: string; earningsUrl: string };
  /** Security notice: the bank account for payouts was changed. */
  'payout-account-changed': { firstName: string; bankName: string; last4: string; earningsUrl: string };
  /** The bank details were rejected by an admin, or a transfer came back. */
  'payout-problem': { firstName: string; kind: 'account_rejected' | 'transfer_failed'; reason: string; amount: string | null; earningsUrl: string };
  /** To the host. `amount` is the payout on hold, or for a deposit dispute what the host asked to keep. */
  'dispute-opened': {
    firstName: string;
    kind: 'guest' | 'chargeback' | 'deposit';
    guestName: string;
    listingTitle: string;
    stay: string;
    reason: string | null;
    amount: string | null;
    reservationUrl: string;
  };
  /** To the guest and the host. `refund` is what the guest gets back, `hostAmount` what the host keeps. */
  'dispute-decided': {
    firstName: string;
    role: 'guest' | 'host';
    kind: 'guest' | 'chargeback';
    decision: 'full' | 'partial' | 'none';
    otherName: string;
    listingTitle: string;
    stay: string;
    refund: string | null;
    hostAmount: string | null;
    note: string | null;
    url: string;
  };
  /** To the guest, 7 days before a month: what's due and how it's paid. `card` like 'Visa ending 4242' when autopay is on. */
  'rent-notice': RentEmailBase & { hostName: string; dueOn: string; card: string | null; payUrl: string };
  /** To the guest: a month's rent was paid (`autopaid`: charged to the saved card). */
  'rent-paid': RentEmailBase & { paidWith: string; autopaid: boolean; tripUrl: string };
  /** Unpaid on the due day: the demand to the guest, with a copy to the host (`role`). */
  'rent-demand': RentEmailBase & {
    role: 'guest' | 'host';
    otherName: string;
    /** The saved card was declined. */
    declined: boolean;
    /** Last day to pay and the day the stay ends, e.g. 'Sun, Feb 21' and 'Mon, Feb 22'. */
    payBy: string;
    endsOn: string;
    url: string;
  };
  /** To the guest on day 5: the same deadline, 2 days left. */
  'rent-reminder': RentEmailBase & { payBy: string; endsOn: string; payUrl: string };
  /** The stay ended for unpaid rent. To the guest, the host and admins. */
  'stay-ended-unpaid': RentEmailBase & {
    role: 'guest' | 'host' | 'admin';
    guestName: string;
    hostName: string;
    endsOn: string;
    daysStayed: number;
    /** Rent for the days stayed, taken from the deposit. */
    fromDeposit: string;
    /** Not covered by the deposit, else null. */
    stillOwed: string | null;
    /** The host's payout from the deposit. */
    hostAmount: string;
    url: string;
  };
  /** The guest is leaving early: to the guest, with a copy to the host. Days like 'Fri, Apr 9'. */
  'notice-given': MoveOutEmailBase & {
    role: 'guest' | 'host';
    moveOut: string;
    /** The check-out before the notice; the days in between are open again. */
    oldMoveOut: string;
    /** The last month and its rent, e.g. 'Mar 15 – Apr 9', 25, '฿14,516'. */
    lastMonth: { period: string; days: number; amount: string; paid: boolean };
    /** False when the stay has no deposit. */
    hasDeposit: boolean;
  };
  /** To the host: the guest asks for more months. */
  'stay-longer-request': MoveOutEmailBase & { months: number; until: string; checkOut: string; answerBy: string; monthlyPayout: string };
  /** To the guest: the host's answer, or none in 24 hours. */
  'stay-longer-answer': MoveOutEmailBase & { answer: 'accepted' | 'declined' | 'expired'; months: number; until: string; checkOut: string };
  /** To the host on move-out day: send damage items by `sendBy`, or the deposit goes back. */
  'deposit-open': MoveOutEmailBase & { deposit: string; sendBy: string };
  /** To the guest: the host's damage items. `back` is what comes back if they agree. */
  'deposit-items': MoveOutEmailBase & { items: { label: string; amount: string }[]; deposit: string; back: string; respondBy: string };
  /** To both sides: the deposit is settled. `kept` and `back` are null when they're zero. */
  'deposit-settled': MoveOutEmailBase & {
    role: 'guest' | 'host';
    reason: 'nothing_sent' | 'agreed' | 'no_answer' | 'decided';
    deposit: string;
    kept: string | null;
    back: string | null;
    /** The admin's note, after a dispute. */
    note: string | null;
  };
}

/** Fields every move-out email gets; `url` is the trip or the reservation page. */
interface MoveOutEmailBase {
  firstName: string;
  otherName: string;
  listingTitle: string;
  url: string;
}

/** Fields every rent email gets. `period` like 'Feb 15 – Mar 15'; money like '฿18,000'. */
interface RentEmailBase {
  firstName: string;
  listingTitle: string;
  period: string;
  amount: string;
}

export interface EmailJob<T extends EmailTemplate = EmailTemplate> {
  template: T;
  to: string;
  data: EmailTemplateData[T];
  /** Optional user id, for the email log and preferences. */
  userId?: string;
  /** Attaches this payment's receipt as a PDF (`seq` as in GET /bookings/:id/receipts/:seq). */
  receipt?: { bookingId: string; seq: number };
}
