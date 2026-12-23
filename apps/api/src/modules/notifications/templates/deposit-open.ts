import { b, button, callout, p, renderLayout, summary, type EmailRenderer } from './layout';
import { FOOTERS, possessive } from './parts';

/** To the host on move-out day: send damage items within 3 days, or the whole deposit goes back. */
export const render: EmailRenderer<'deposit-open'> = (d) =>
  renderLayout({
    subject: `${d.otherName} moves out today: check the room by ${d.sendBy}`,
    preheader: `Send anything damaged or missing, or the full ${d.deposit} deposit goes back.`,
    heading: `Check the room after ${d.otherName} leaves`,
    blocks: [
      p(`Hi ${d.firstName}, ${possessive(d.otherName)} stay at ${d.listingTitle} ends today. We hold a deposit of ${d.deposit}.`),
      summary(d.listingTitle, 'Move-out day', [
        ['Deposit held', d.deposit],
        ['Send items by', d.sendBy],
      ]),
      callout('brand', 'If something is damaged or missing, send it with an amount and a photo by ', b(d.sendBy), '. If you send nothing, the whole deposit goes back.'),
      button('Open the reservation', d.url),
    ],
    footer: FOOTERS.host,
  });
