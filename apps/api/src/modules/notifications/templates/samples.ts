import type { BookingEmailBase, EmailTemplate, EmailTemplateData } from '@hongwang/shared';

/**
 * Sample data for the dev preview (GET /notifications/dev/preview) and the template tests.
 * Matches the design canvas: Daniel books Ploy's "Sunny studio near BTS Ari", Sat, Dec 12 – Tue, Dec 15.
 */
export interface EmailSample<T extends EmailTemplate> {
  /** URL-safe name, e.g. 'default', 'hold', 'by-host' */
  variant: string;
  data: EmailTemplateData[T];
}

export type EmailSamples = { readonly [T in EmailTemplate]: readonly [EmailSample<T>, ...EmailSample<T>[]] };

const BOOKING_ID = '3f6c2a9e-1b7d-4e2a-9c51-7a0d2e8b4f10';
const LISTING_ID = '9a1d4c7e-52b0-4f3a-8e6d-1c2b3a4d5e6f';
const THREAD_ID = '5d2e8f1a-3c4b-4d6e-9f70-8a1b2c3d4e5f';

export function emailSamples(webOrigin = 'http://localhost:3000'): EmailSamples {
  const o = webOrigin.replace(/\/+$/, '');
  const stay = { listingTitle: 'Sunny studio near BTS Ari', ref: 'BK-7F3K2Q', checkIn: 'Sat, Dec 12', checkOut: 'Tue, Dec 15', nights: 3, guests: 2 };
  const guest: BookingEmailBase = { firstName: 'Daniel', otherName: 'Ploy', ...stay };
  const host: BookingEmailBase = { firstName: 'Ploy', otherName: 'Daniel', ...stay };
  const tripUrl = `${o}/trips/${BOOKING_ID}`;
  const reservationUrl = `${o}/host/reservations/${BOOKING_ID}`;
  const listingUrl = `${o}/rooms/${LISTING_ID}`;
  // Daniel's month 2 at Ploy's (design E3), the card declined on Feb 15.
  const rent = { firstName: 'Daniel', listingTitle: 'Quiet 1-bed with balcony', period: 'Feb 15 – Mar 15', amount: '฿18,000' };
  const rentPayUrl = `${o}/trips/${BOOKING_ID}/rent/2`;
  const late = { payBy: 'Sun, Feb 21', endsOn: 'Mon, Feb 22' };
  const ended = { guestName: 'Daniel', hostName: 'Ploy', endsOn: 'Mon, Feb 22', daysStayed: 7, fromDeposit: '฿4,500', stillOwed: null, hostAmount: '฿4,275' };
  // Leaving early, staying longer and the deposit (designs E3, E5).
  const leaving = { listingTitle: 'Quiet 1-bed with balcony' };
  const toDaniel = { ...leaving, firstName: 'Daniel', otherName: 'Ploy', url: tripUrl };
  const toPloy = { ...leaving, firstName: 'Ploy', otherName: 'Daniel', url: reservationUrl };
  const notice = { moveOut: 'Fri, Apr 9', oldMoveOut: 'Thu, Apr 15', lastMonth: { period: 'Mar 15 – Apr 9', days: 25, amount: '฿14,516', paid: false }, hasDeposit: true };
  const longer = { months: 2, until: 'Tue, Jun 15', checkOut: 'Thu, Apr 15' };
  const kettle = { deposit: '฿36,000', kept: '฿650', back: '฿35,350', note: null };
  const loft = { title: 'Loft above a coffee shop', area: 'Saphan Khwai, Bangkok', before: '฿1,110', now: '฿990', url: listingUrl };
  const decided = {
    kind: 'guest',
    decision: 'partial',
    listingTitle: 'Canal-view room in Bang Rak',
    stay: 'Tue, Dec 8 – Fri, Dec 11',
    refund: '฿3,900',
    hostAmount: '฿1,710',
    note: 'The air-con wasn’t fixed for 2 of the 3 nights, so we’re refunding those nights.',
  } as const;

  return {
    'verify-email': [{ variant: 'default', data: { firstName: 'Daniel', verifyUrl: `${o}/verify-email?token=sample-verify-token`, expiresIn: '24 hours' } }],
    'password-reset': [{ variant: 'default', data: { firstName: 'Daniel', resetUrl: `${o}/reset-password?token=sample-reset-token`, expiresIn: '30 minutes' } }],
    welcome: [{ variant: 'default', data: { firstName: 'Daniel', exploreUrl: `${o}/` } }],
    'booking-requested-host': [
      {
        variant: 'default',
        data: {
          ...host,
          message: 'Hi Ploy! I’m in Ari for a design workshop that week.\nCould I drop my bags off around noon?',
          payout: '฿3,720',
          respondBy: 'Fri, Dec 11, 14:02',
          reservationUrl,
        },
      },
      { variant: 'no-message', data: { ...host, message: null, payout: '฿3,720', respondBy: 'Fri, Dec 11, 14:02', reservationUrl } },
    ],
    'booking-request-sent-guest': [
      { variant: 'default', data: { ...guest, total: '฿4,290', respondBy: 'Fri, Dec 11, 14:02', tripUrl } },
    ],
    'booking-approved-guest': [
      { variant: 'default', data: { ...guest, total: '฿4,290', payBy: 'Thu, Dec 10, 14:17', checkoutUrl: `${o}/checkout/${BOOKING_ID}` } },
    ],
    'booking-offer-guest': [{ variant: 'default', data: { ...guest, total: '฿3,630', oldTotal: '฿4,290', answerBy: 'Fri, Dec 11, 14:02', tripUrl } }],
    'booking-rejected-guest': [
      { variant: 'default', data: { ...guest, searchUrl: `${o}/search?checkIn=2026-12-12&checkOut=2026-12-15&guests=2` } },
    ],
    'booking-expired-guest': [
      { variant: 'hold', data: { ...guest, reason: 'hold', listingUrl } },
      { variant: 'request', data: { ...guest, reason: 'request', listingUrl } },
      { variant: 'offer', data: { ...guest, reason: 'offer', listingUrl } },
    ],
    'booking-confirmed-guest': [
      {
        variant: 'default',
        data: {
          ...guest,
          total: '฿4,290',
          address: '88/12 Phahon Yothin Soi 7, Ari, Bangkok 10400',
          checkInFrom: '14:00',
          checkOutBy: '11:00',
          tripUrl,
        },
      },
    ],
    'booking-confirmed-host': [{ variant: 'default', data: { ...host, payout: '฿3,720', reservationUrl } }],
    'booking-cancelled-guest': [
      { variant: 'by-guest', data: { ...guest, cancelledBy: 'guest', refund: '฿2,100', tripUrl } },
      { variant: 'by-host', data: { ...guest, cancelledBy: 'host', refund: '฿4,290', tripUrl } },
      { variant: 'no-refund', data: { ...guest, cancelledBy: 'guest', refund: '฿0', tripUrl } },
      { variant: 'by-admin', data: { ...guest, cancelledBy: 'admin', refund: '฿4,290', tripUrl } },
      { variant: 'by-system', data: { ...guest, cancelledBy: 'system', refund: '฿0', tripUrl } },
    ],
    'booking-cancelled-host': [
      { variant: 'by-guest', data: { ...host, cancelledBy: 'guest', penalty: null, reservationUrl } },
      { variant: 'by-host', data: { ...host, cancelledBy: 'host', penalty: '฿372', reservationUrl } },
      { variant: 'by-host-no-fee', data: { ...host, cancelledBy: 'host', penalty: null, reservationUrl } },
      { variant: 'by-admin', data: { ...host, cancelledBy: 'admin', penalty: null, reservationUrl } },
      { variant: 'by-system', data: { ...host, cancelledBy: 'system', penalty: null, reservationUrl } },
    ],
    'booking-payment-refunded-late': [{ variant: 'default', data: { ...guest, refund: '฿4,290', listingUrl } }],
    'listing-published-host': [{ variant: 'default', data: { firstName: 'Ploy', listingTitle: 'Sunny studio near BTS Ari', listingUrl } }],
    'new-message': [
      {
        variant: 'default',
        data: { firstName: 'Ploy', senderName: 'Daniel', listingTitle: 'Sunny studio near BTS Ari', preview: 'Hi Ploy, is the desk big enough for two monitors?', unreadCount: 1, threadUrl: `${o}/inbox/${THREAD_ID}` },
      },
      {
        variant: 'several-masked',
        data: { firstName: 'Ploy', senderName: 'Daniel', listingTitle: 'Sunny studio near BTS Ari', preview: 'You can reach me on [hidden]', unreadCount: 3, threadUrl: `${o}/inbox/${THREAD_ID}` },
      },
    ],
    'price-drops': [
      { variant: 'one', data: { firstName: 'Daniel', rooms: [loft], savedUrl: `${o}/saved` } },
      { variant: 'several', data: { firstName: 'Daniel', rooms: [loft, { ...loft, title: 'Garden room in a teak house', area: 'Pradiphat, Bangkok', before: '฿1,900', now: '฿1,650' }], savedUrl: `${o}/saved` } },
    ],
    'data-export-ready': [{ variant: 'default', data: { firstName: 'Daniel', until: 'Wed, Dec 30', accountUrl: `${o}/account?section=privacy` } }],
    'review-reminder': [
      { variant: 'guest-opened', data: { firstName: 'Daniel', otherName: 'Ploy', listingTitle: stay.listingTitle, role: 'guest', kind: 'opened', lastDay: 'Tue, Dec 29', reviewUrl: `${tripUrl}/review` } },
      { variant: 'host-closing', data: { firstName: 'Ploy', otherName: 'Daniel', listingTitle: stay.listingTitle, role: 'host', kind: 'closing', lastDay: 'Tue, Dec 29', reviewUrl: `${reservationUrl}/review` } },
    ],
    'review-published': [{ variant: 'default', data: { firstName: 'Daniel', otherName: 'Ploy', listingTitle: stay.listingTitle, reviewUrl: `${tripUrl}/review` } }],
    'listing-changes-requested': [
      {
        variant: 'default',
        data: { firstName: 'Ploy', listingTitle: 'Rooftop room in Thonglor', message: 'Please remove the LINE ID from your description. Guests can message you on Hongwang.', editUrl: `${o}/host/listings/${LISTING_ID}/edit` },
      },
    ],
    'identity-approved': [{ variant: 'default', data: { firstName: 'Arthit', listingsUrl: `${o}/host/listings` } }],
    'identity-rejected': [
      {
        variant: 'retake',
        data: { firstName: 'Arthit', reason: 'A photo was blurry or cropped.', message: 'The back of the card is out of focus. Retake it in good light.', canRetry: true, retakeUrl: `${o}/host/onboarding` },
      },
      {
        variant: 'fraud',
        data: { firstName: 'Arthit', reason: 'We couldn’t verify these documents. Our trust team will contact you.', message: null, canRetry: false, retakeUrl: `${o}/host/onboarding` },
      },
    ],
    'payout-sent': [
      {
        variant: 'default',
        data: {
          firstName: 'Ploy',
          amount: '฿3,720',
          bankName: 'Kasikornbank',
          last4: '7890',
          reference: 'DEMO-TRF-20261213',
          stays: 'Daniel M. · Sat, Dec 12 – Tue, Dec 15',
          earningsUrl: `${o}/host/earnings`,
        },
      },
    ],
    'payout-account-changed': [
      { variant: 'default', data: { firstName: 'Ploy', bankName: 'Kasikornbank', last4: '7890', earningsUrl: `${o}/host/earnings` } },
    ],
    'payout-problem': [
      {
        variant: 'failed',
        data: { firstName: 'Ploy', kind: 'transfer_failed', reason: 'The bank says the account is closed.', amount: '฿3,720', earningsUrl: `${o}/host/earnings` },
      },
      {
        variant: 'rejected',
        data: { firstName: 'Ploy', kind: 'account_rejected', reason: 'The account name doesn’t match your ID.', amount: null, earningsUrl: `${o}/host/earnings` },
      },
    ],
    'dispute-opened': [
      {
        variant: 'guest',
        data: { firstName: 'Krit', kind: 'guest', guestName: 'Mia', listingTitle: 'Canal-view room in Bang Rak', stay: 'Tue, Dec 8 – Fri, Dec 11', reason: 'Something doesn’t work', amount: '฿5,430', reservationUrl: reservationUrl },
      },
      {
        variant: 'chargeback',
        data: { firstName: 'Krit', kind: 'chargeback', guestName: 'Mia', listingTitle: 'Canal-view room in Bang Rak', stay: 'Tue, Dec 8 – Fri, Dec 11', reason: null, amount: '฿5,430', reservationUrl: reservationUrl },
      },
      {
        variant: 'deposit',
        data: { firstName: 'Ploy', kind: 'deposit', guestName: 'Daniel', listingTitle: 'Quiet 1-bed with balcony', stay: 'Fri, Jan 15 – Thu, Apr 15', reason: null, amount: '฿650', reservationUrl: reservationUrl },
      },
    ],
    'dispute-decided': [
      {
        variant: 'guest-partial',
        data: { ...decided, firstName: 'Mia', role: 'guest', otherName: 'Krit', url: tripUrl },
      },
      {
        variant: 'host-partial',
        data: { ...decided, firstName: 'Krit', role: 'host', otherName: 'Mia', url: reservationUrl },
      },
      {
        variant: 'host-chargeback-lost',
        data: { ...decided, kind: 'chargeback', decision: 'full', refund: '฿6,270', hostAmount: '฿0', note: null, firstName: 'Krit', role: 'host', otherName: 'Mia', url: reservationUrl },
      },
    ],
    'rent-notice': [
      { variant: 'autopay', data: { ...rent, hostName: 'Ploy', dueOn: 'Mon, Feb 15', card: 'Visa ending 4242', payUrl: rentPayUrl } },
      { variant: 'link', data: { ...rent, hostName: 'Ploy', dueOn: 'Mon, Feb 15', card: null, payUrl: rentPayUrl } },
    ],
    'rent-paid': [
      { variant: 'autopay', data: { ...rent, paidWith: 'Visa ending 4242', autopaid: true, tripUrl } },
      { variant: 'link', data: { ...rent, paidWith: 'PromptPay', autopaid: false, tripUrl } },
    ],
    'rent-demand': [
      { variant: 'guest-declined', data: { ...rent, ...late, role: 'guest', otherName: 'Ploy', declined: true, url: rentPayUrl } },
      { variant: 'host', data: { ...rent, ...late, firstName: 'Ploy', role: 'host', otherName: 'Daniel', declined: false, url: reservationUrl } },
    ],
    'rent-reminder': [{ variant: 'default', data: { ...rent, ...late, payUrl: rentPayUrl } }],
    'stay-ended-unpaid': [
      { variant: 'guest', data: { ...rent, ...ended, role: 'guest', url: tripUrl } },
      { variant: 'host', data: { ...rent, ...ended, firstName: 'Ploy', role: 'host', url: reservationUrl } },
      { variant: 'admin-owed', data: { ...rent, ...ended, firstName: 'Admin', role: 'admin', fromDeposit: '฿0', stillOwed: '฿4,500', hostAmount: '฿0', url: `${o}/admin/payouts` } },
    ],
    'notice-given': [
      { variant: 'guest', data: { ...toDaniel, ...notice, role: 'guest' } },
      { variant: 'host', data: { ...toPloy, ...notice, role: 'host' } },
    ],
    'stay-longer-request': [{ variant: 'default', data: { ...toPloy, ...longer, answerBy: 'Thu, Mar 11, 10:20', monthlyPayout: '฿17,100' } }],
    'stay-longer-answer': [
      { variant: 'accepted', data: { ...toDaniel, ...longer, answer: 'accepted' } },
      { variant: 'declined', data: { ...toDaniel, ...longer, answer: 'declined' } },
      { variant: 'expired', data: { ...toDaniel, ...longer, months: 1, answer: 'expired' } },
    ],
    'deposit-open': [{ variant: 'default', data: { ...toPloy, deposit: '฿36,000', sendBy: 'Sun, Apr 18' } }],
    'deposit-items': [
      { variant: 'default', data: { ...toDaniel, items: [{ label: 'Broken kettle', amount: '฿650' }], deposit: '฿36,000', back: '฿35,350', respondBy: 'Sun, Apr 18' } },
    ],
    'deposit-settled': [
      { variant: 'guest-agreed', data: { ...toDaniel, ...kettle, role: 'guest', reason: 'agreed' } },
      { variant: 'host-no-answer', data: { ...toPloy, ...kettle, role: 'host', reason: 'no_answer' } },
      { variant: 'guest-full', data: { ...toDaniel, ...kettle, kept: null, back: '฿36,000', role: 'guest', reason: 'nothing_sent' } },
      { variant: 'host-decided', data: { ...toPloy, ...kettle, kept: '฿300', back: '฿35,700', role: 'host', reason: 'decided', note: 'The kettle was already old, so we’re taking off part of its price.' } },
    ],
  };
}

/** The URL each template's primary button points at (what the tests assert is in the HTML). */
export const MAIN_URL_KEY: { readonly [T in EmailTemplate]: keyof EmailTemplateData[T] & string } = {
  'verify-email': 'verifyUrl',
  'password-reset': 'resetUrl',
  welcome: 'exploreUrl',
  'booking-requested-host': 'reservationUrl',
  'booking-request-sent-guest': 'tripUrl',
  'booking-approved-guest': 'checkoutUrl',
  'booking-offer-guest': 'tripUrl',
  'booking-rejected-guest': 'searchUrl',
  'booking-expired-guest': 'listingUrl',
  'booking-confirmed-guest': 'tripUrl',
  'booking-confirmed-host': 'reservationUrl',
  'booking-cancelled-guest': 'tripUrl',
  'booking-cancelled-host': 'reservationUrl',
  'booking-payment-refunded-late': 'listingUrl',
  'listing-published-host': 'listingUrl',
  'new-message': 'threadUrl',
  'price-drops': 'savedUrl',
  'data-export-ready': 'accountUrl',
  'review-reminder': 'reviewUrl',
  'review-published': 'reviewUrl',
  'listing-changes-requested': 'editUrl',
  'identity-approved': 'listingsUrl',
  'identity-rejected': 'retakeUrl',
  'payout-sent': 'earningsUrl',
  'payout-account-changed': 'earningsUrl',
  'payout-problem': 'earningsUrl',
  'dispute-opened': 'reservationUrl',
  'dispute-decided': 'url',
  'rent-notice': 'payUrl',
  'rent-paid': 'tripUrl',
  'rent-demand': 'url',
  'rent-reminder': 'payUrl',
  'stay-ended-unpaid': 'url',
  'notice-given': 'url',
  'stay-longer-request': 'url',
  'stay-longer-answer': 'url',
  'deposit-open': 'url',
  'deposit-items': 'url',
  'deposit-settled': 'url',
};
