import { b, button, note, p, renderLayout, summary, type EmailRenderer } from './layout';
import { FOOTERS } from './parts';

/** To the guest, 7 days before a month starts: the rent, the due day and how it's paid. */
export const render: EmailRenderer<'rent-notice'> = (d) =>
  renderLayout({
    subject: `Rent for ${d.period}: ${d.amount} due ${d.dueOn}`,
    preheader: d.card ? `We’ll charge your ${d.card} on ${d.dueOn}.` : `Pay ${d.amount} by ${d.dueOn}.`,
    heading: `Your rent for ${d.period}`,
    blocks: [
      p(`Hi ${d.firstName}, your next month at ${d.hostName}’s place starts on ${d.dueOn}.`),
      summary(d.listingTitle, d.period, [
        ['Rent', d.amount],
        ['Due', d.dueOn],
        ['Paying with', d.card ?? 'Card or PromptPay, from the link'],
      ]),
      d.card
        ? p('We’ll charge your ', b(d.card), ` on ${d.dueOn}. Nothing to do, unless you’d rather pay now or use PromptPay.`)
        : p('Pay by ', b(d.dueOn), ' from the link below, by card or PromptPay.'),
      button(d.card ? 'See or pay now' : `Pay ${d.amount}`, d.payUrl),
      note(`Electricity and water are paid to ${d.hostName} directly.`),
    ],
    footer: FOOTERS.guest,
  });
