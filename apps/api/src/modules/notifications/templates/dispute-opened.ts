import { button, callout, p, renderLayout, summary, type EmailRenderer } from './layout';
import { FOOTERS } from './parts';

/** To the host: a guest reported a problem, or the guest's bank disputed the card payment. */
export const render: EmailRenderer<'dispute-opened'> = (d) => {
  const guest = d.kind === 'guest';
  const held = d.amount ? `Your payout of ${d.amount} is on hold` : 'Your payout for this stay is on hold';
  return renderLayout({
    subject: guest ? `${d.guestName} reported a problem with their stay` : `A card payment for ${d.listingTitle} was disputed`,
    preheader: `${held} while we look into it.`,
    heading: guest ? `${d.guestName} reported a problem` : 'The guest’s bank disputed the payment',
    blocks: [
      p(
        guest
          ? `Hi ${d.firstName}, ${d.guestName} told us something went wrong during their stay${d.reason ? `: ${d.reason.toLowerCase()}` : ''}.`
          : `Hi ${d.firstName}, ${d.guestName}’s bank opened a chargeback on the card payment for this stay.`,
      ),
      summary(d.listingTitle, d.stay, d.amount ? [['Payout on hold', d.amount]] : []),
      callout('warn', `${held} while we look into it. We’ll email you the decision.`),
      p(guest ? 'If you can help, reply to the guest in your inbox: our team reads the conversation.' : 'The bank decides chargebacks. We send the evidence we have from the booking.'),
      button('Open the reservation', d.reservationUrl),
    ],
    footer: FOOTERS.host,
  });
};
