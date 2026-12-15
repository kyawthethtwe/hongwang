import { b, button, callout, p, renderLayout, summary, type EmailRenderer } from './layout';
import { FOOTERS } from './parts';

/** To the guest on day 5 of late rent: the same deadline, 2 days left. */
export const render: EmailRenderer<'rent-reminder'> = (d) =>
  renderLayout({
    subject: `2 days left: pay ${d.amount} by ${d.payBy}`,
    preheader: `If it isn’t paid by ${d.payBy}, your stay ends on ${d.endsOn}.`,
    heading: '2 days left to pay your rent',
    blocks: [
      p(`Hi ${d.firstName}, the rent for ${d.period} still isn’t paid.`),
      summary(d.listingTitle, d.period, [
        ['Rent', d.amount],
        ['Pay by', d.payBy],
      ]),
      callout('danger', 'Pay ', b(d.amount), ' by ', b(d.payBy), `, or your stay ends on ${d.endsOn}.`),
      button(`Pay ${d.amount}`, d.payUrl),
    ],
    footer: FOOTERS.guest,
  });
