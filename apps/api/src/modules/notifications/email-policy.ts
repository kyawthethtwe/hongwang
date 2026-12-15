import type { EmailTemplate, NotificationEvent } from '@hongwang/shared';

/**
 * Which preferences row (design B6) governs each email. `null` = account mail (verify, reset,
 * welcome, listing live) that is always sent. Every current booking email maps to
 * 'booking_updates', whose email channel is locked, so today nothing is skipped. Reminder,
 * message and marketing emails added later map to their event and then honour the toggle.
 */
export const EMAIL_TEMPLATE_EVENT: { readonly [T in EmailTemplate]: NotificationEvent | null } = {
  'verify-email': null,
  'password-reset': null,
  welcome: null,
  'booking-requested-host': 'booking_updates',
  'booking-request-sent-guest': 'booking_updates',
  'booking-approved-guest': 'booking_updates',
  'booking-rejected-guest': 'booking_updates',
  'booking-expired-guest': 'booking_updates',
  'booking-confirmed-guest': 'booking_updates',
  'booking-confirmed-host': 'booking_updates',
  'booking-cancelled-guest': 'booking_updates',
  'booking-cancelled-host': 'booking_updates',
  'booking-payment-refunded-late': 'booking_updates',
  'listing-published-host': null,
  'new-message': 'messages',
  'review-reminder': 'reminders',
  'review-published': 'booking_updates',
  'listing-changes-requested': null,
  'identity-approved': null,
  'identity-rejected': null,
  'payout-sent': null,
  'payout-account-changed': null,
  'payout-problem': null,
  'dispute-opened': 'booking_updates',
  'dispute-decided': 'booking_updates',
  'rent-notice': 'booking_updates',
  'rent-paid': 'booking_updates',
  'rent-demand': 'booking_updates',
  'rent-reminder': 'booking_updates',
  'stay-ended-unpaid': 'booking_updates',
};
