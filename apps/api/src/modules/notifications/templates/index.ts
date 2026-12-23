import { EMAIL_TEMPLATES, type EmailTemplate, type EmailTemplateData } from '@hongwang/shared';
import * as bookingApprovedGuest from './booking-approved-guest';
import * as bookingCancelledGuest from './booking-cancelled-guest';
import * as bookingCancelledHost from './booking-cancelled-host';
import * as bookingConfirmedGuest from './booking-confirmed-guest';
import * as bookingConfirmedHost from './booking-confirmed-host';
import * as bookingExpiredGuest from './booking-expired-guest';
import * as bookingOfferGuest from './booking-offer-guest';
import * as bookingPaymentRefundedLate from './booking-payment-refunded-late';
import * as bookingRejectedGuest from './booking-rejected-guest';
import * as bookingRequestSentGuest from './booking-request-sent-guest';
import * as bookingRequestedHost from './booking-requested-host';
import * as dataExportReady from './data-export-ready';
import * as depositItems from './deposit-items';
import * as depositOpen from './deposit-open';
import * as depositSettled from './deposit-settled';
import * as disputeDecided from './dispute-decided';
import * as disputeOpened from './dispute-opened';
import type { EmailRenderer, RenderedEmail } from './layout';
import * as identityApproved from './identity-approved';
import * as identityRejected from './identity-rejected';
import * as listingChangesRequested from './listing-changes-requested';
import * as listingPublishedHost from './listing-published-host';
import * as newMessage from './new-message';
import * as noticeGiven from './notice-given';
import * as reviewPublished from './review-published';
import * as reviewReminder from './review-reminder';
import * as passwordReset from './password-reset';
import * as payoutAccountChanged from './payout-account-changed';
import * as payoutProblem from './payout-problem';
import * as payoutSent from './payout-sent';
import * as priceDrops from './price-drops';
import * as rentDemand from './rent-demand';
import * as rentNotice from './rent-notice';
import * as rentPaid from './rent-paid';
import * as rentReminder from './rent-reminder';
import * as stayEndedUnpaid from './stay-ended-unpaid';
import * as stayLongerAnswer from './stay-longer-answer';
import * as stayLongerRequest from './stay-longer-request';
import * as verifyEmail from './verify-email';
import * as welcome from './welcome';

export { escapeHtml, type RenderedEmail } from './layout';

/**
 * One renderer per EMAIL_TEMPLATES entry. The mapped type makes this exhaustive: adding a
 * template to @hongwang/shared without a file here is a compile error.
 */
export const EMAIL_RENDERERS: { readonly [T in EmailTemplate]: EmailRenderer<T> } = {
  'verify-email': verifyEmail.render,
  'password-reset': passwordReset.render,
  welcome: welcome.render,
  'booking-requested-host': bookingRequestedHost.render,
  'booking-request-sent-guest': bookingRequestSentGuest.render,
  'booking-approved-guest': bookingApprovedGuest.render,
  'booking-offer-guest': bookingOfferGuest.render,
  'booking-rejected-guest': bookingRejectedGuest.render,
  'booking-expired-guest': bookingExpiredGuest.render,
  'booking-confirmed-guest': bookingConfirmedGuest.render,
  'booking-confirmed-host': bookingConfirmedHost.render,
  'booking-cancelled-guest': bookingCancelledGuest.render,
  'booking-cancelled-host': bookingCancelledHost.render,
  'booking-payment-refunded-late': bookingPaymentRefundedLate.render,
  'listing-published-host': listingPublishedHost.render,
  'new-message': newMessage.render,
  'price-drops': priceDrops.render,
  'data-export-ready': dataExportReady.render,
  'review-reminder': reviewReminder.render,
  'review-published': reviewPublished.render,
  'listing-changes-requested': listingChangesRequested.render,
  'identity-approved': identityApproved.render,
  'identity-rejected': identityRejected.render,
  'payout-sent': payoutSent.render,
  'payout-account-changed': payoutAccountChanged.render,
  'payout-problem': payoutProblem.render,
  'dispute-opened': disputeOpened.render,
  'dispute-decided': disputeDecided.render,
  'rent-notice': rentNotice.render,
  'rent-paid': rentPaid.render,
  'rent-demand': rentDemand.render,
  'rent-reminder': rentReminder.render,
  'stay-ended-unpaid': stayEndedUnpaid.render,
  'notice-given': noticeGiven.render,
  'stay-longer-request': stayLongerRequest.render,
  'stay-longer-answer': stayLongerAnswer.render,
  'deposit-open': depositOpen.render,
  'deposit-items': depositItems.render,
  'deposit-settled': depositSettled.render,
};

export function isEmailTemplate(value: unknown): value is EmailTemplate {
  return typeof value === 'string' && (EMAIL_TEMPLATES as readonly string[]).includes(value);
}

/** Renders a template to { subject, html, text }. Throws on an unknown template name. */
export function renderEmail<T extends EmailTemplate>(template: T, data: EmailTemplateData[T]): RenderedEmail {
  if (!isEmailTemplate(template)) throw new Error(`Unknown email template "${String(template)}"`);
  const render: EmailRenderer<T> = EMAIL_RENDERERS[template];
  return render(data);
}
