import { button, p, renderLayout, summary, type EmailRenderer } from './layout';
import { FOOTERS } from './parts';

/** To the guest: a month's rent was paid (by autopay or from the link). */
export const render: EmailRenderer<'rent-paid'> = (d) =>
  renderLayout({
    subject: `Rent paid: ${d.amount} for ${d.period}`,
    preheader: d.autopaid ? `We charged ${d.amount} to your ${d.paidWith}.` : `Thanks, we got ${d.amount}.`,
    heading: 'Rent paid',
    blocks: [
      p(d.autopaid ? `Hi ${d.firstName}, we charged ${d.amount} to your ${d.paidWith} for ${d.period}.` : `Hi ${d.firstName}, thanks for paying ${d.amount} for ${d.period}.`),
      summary(d.listingTitle, d.period, [
        ['Rent', d.amount],
        ['Paid with', d.paidWith],
      ]),
      button('See your stay', d.tripUrl),
    ],
    footer: FOOTERS.guest,
  });
