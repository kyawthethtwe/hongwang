import type { EmailTemplateData } from '@hongwang/shared';
import { button, callout, p, quote, renderLayout, summary, type EmailRenderer } from './layout';
import { FOOTERS, isZeroMoney } from './parts';

type Data = EmailTemplateData['dispute-decided'];

function subject(d: Data): string {
  if (d.kind === 'chargeback') return `The chargeback is closed: ${d.listingTitle}`;
  return d.role === 'guest' ? `Decision on your problem report: ${d.listingTitle}` : `Decision on ${d.otherName}’s problem report: ${d.listingTitle}`;
}

function outcome(d: Data): string {
  if (d.kind === 'chargeback') {
    return d.decision === 'full'
      ? 'The bank decided for the guest, so there is no payout for this stay. If it was already sent, it comes off your next payout.'
      : `The bank decided in your favour. Your payout${d.hostAmount ? ` of ${d.hostAmount}` : ''} is back on its way.`;
  }
  if (d.role === 'guest') {
    return d.refund
      ? `We’re refunding ${d.refund} to your card. It should arrive within 5–10 business days.`
      : 'We looked into it and no refund is due for this stay.';
  }
  return d.hostAmount && !isZeroMoney(d.hostAmount)
    ? `${d.refund ? `${d.otherName} gets ${d.refund} back, and y` : 'Y'}our payout of ${d.hostAmount} is no longer on hold.`
    : `${d.otherName} gets ${d.refund ?? 'a full refund'} back, so there is no payout for this stay.`;
}

/** To the guest and host once a dispute is decided (by an admin, or by the bank for a chargeback). */
export const render: EmailRenderer<'dispute-decided'> = (d) =>
  renderLayout({
    subject: subject(d),
    preheader: outcome(d),
    heading: d.kind === 'chargeback' ? 'The chargeback is closed' : 'We’ve made a decision',
    blocks: [
      p(`Hi ${d.firstName}, here is the outcome for the stay at ${d.listingTitle}.`),
      summary(d.listingTitle, d.stay, [
        ...(d.refund ? ([['Refunded to the guest', d.refund]] as const) : []),
        ...(d.role === 'host' && d.hostAmount ? ([['Your payout', d.hostAmount]] as const) : []),
      ]),
      callout(d.decision === 'none' && d.role === 'guest' ? 'warn' : 'brand', outcome(d)),
      d.note ? quote(d.note, 'Hongwang support') : null,
      button(d.role === 'guest' ? 'Open your trip' : 'Open the reservation', d.url),
    ],
    footer: d.role === 'guest' ? FOOTERS.guest : FOOTERS.host,
  });
