import { b, button, callout, p, renderLayout, summary, type EmailRenderer } from './layout';
import { FOOTERS, possessive } from './parts';

/** Rent unpaid on the due day: the demand to the guest, with a copy to the host. */
export const render: EmailRenderer<'rent-demand'> = (d) => {
  const guest = d.role === 'guest';
  const why = d.declined ? 'the card on file was declined' : 'it wasn’t paid on the due day';
  return renderLayout({
    subject: guest ? `Pay ${d.amount} by ${d.payBy} to keep your stay` : `${possessive(d.otherName)} rent for ${d.period} is late`,
    preheader: guest ? `If it isn’t paid by ${d.payBy}, your stay ends on ${d.endsOn}.` : `We asked ${d.otherName} to pay by ${d.payBy}.`,
    heading: guest ? 'Your rent is late' : `${possessive(d.otherName)} rent is late`,
    blocks: [
      p(
        guest
          ? `Hi ${d.firstName}, the rent for ${d.period} is late: ${why}.`
          : `Hi ${d.firstName}, the rent ${d.otherName} owes for ${d.period} is late: ${why}. We sent this notice:`,
      ),
      summary(d.listingTitle, d.period, [
        ['Rent', d.amount],
        ['Pay by', d.payBy],
      ]),
      callout('danger', guest ? 'Pay ' : `${d.otherName} has to pay `, b(d.amount), ' by ', b(d.payBy), `, or the stay ends on ${d.endsOn}.`),
      guest
        ? p('Paying any time before then keeps your stay. If it ends, the rent for the days you stayed comes off your deposit.')
        : p(`If ${d.otherName} pays, your payout follows as usual. If not, the stay ends on ${d.endsOn} and you get the days stayed from the deposit.`),
      button(guest ? `Pay ${d.amount}` : 'Open the reservation', d.url),
    ],
    footer: guest ? FOOTERS.guest : FOOTERS.host,
  });
};
