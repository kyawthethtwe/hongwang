import { b, button, callout, p, renderLayout, summary, type EmailRenderer } from './layout';
import { FOOTERS } from './parts';

/** To the guest: what the host wants to take off the deposit. */
export const render: EmailRenderer<'deposit-items'> = (d) =>
  renderLayout({
    subject: `${d.otherName} asked to keep part of your deposit`,
    preheader: `Agree or ask our team to look by ${d.respondBy}.`,
    heading: 'Check these before we settle your deposit',
    blocks: [
      p(`Hi ${d.firstName}, after your stay at ${d.listingTitle}, ${d.otherName} listed what was damaged or missing. The photos are on your trip page.`),
      summary(d.listingTitle, `Deposit ${d.deposit}`, [...d.items.map((i) => [i.label, `−${i.amount}`] as [string, string]), ['Back to you', d.back]]),
      callout('warn', 'You have until ', b(d.respondBy), ' to agree or ask our team to look. If you don’t answer, we settle it as shown.'),
      button('See the photos and answer', d.url),
    ],
    footer: FOOTERS.guest,
  });
