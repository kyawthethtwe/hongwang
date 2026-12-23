import { b, button, callout, note, p, renderLayout, type EmailRenderer } from './layout';
import { bookingSummary, FOOTERS, HOLD_MINUTES, shortRange } from './parts';

/** To the guest: the host answered the request with a lower price. */
export const render: EmailRenderer<'booking-offer-guest'> = (d) => {
  const range = shortRange(d.checkIn, d.checkOut);
  return renderLayout({
    subject: `${d.otherName} offers you ${range} for ${d.total}`,
    preheader: `${d.total} instead of ${d.oldTotal}. Accept by ${d.answerBy}.`,
    heading: 'You have a special offer',
    blocks: [
      p(`Good news, ${d.firstName}: ${d.otherName} lowered the price of your stay at ${d.listingTitle}.`),
      callout('brand', b(`${d.total} instead of ${d.oldTotal}.`), ` Accept by ${d.answerBy}.`),
      bookingSummary(d, [
        ['Price before', d.oldTotal],
        ['New price', d.total],
      ]),
      button('See the offer', d.tripUrl),
      note(`The dates aren’t held yet, so someone else can still book them. Once you accept, you have ${HOLD_MINUTES} minutes to pay.`),
    ],
    footer: FOOTERS.guest,
  });
};
