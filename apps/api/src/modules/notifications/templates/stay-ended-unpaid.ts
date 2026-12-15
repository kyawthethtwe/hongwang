import { button, callout, p, renderLayout, summary, type EmailRenderer } from './layout';
import { FOOTERS, plural, possessive } from './parts';

/** The stay ended for unpaid rent. To the guest, the host and admins. */
export const render: EmailRenderer<'stay-ended-unpaid'> = (d) => {
  const days = plural(d.daysStayed, 'day');
  const rows: [string, string][] = [
    ['Stay ended', d.endsOn],
    [`Rent for ${days}`, d.fromDeposit],
  ];
  if (d.stillOwed) rows.push(['Not covered by the deposit', d.stillOwed]);
  const subject =
    d.role === 'guest'
      ? `Your stay ended on ${d.endsOn}`
      : d.role === 'host'
        ? `${possessive(d.guestName)} stay ended on ${d.endsOn}`
        : `Stay ended for unpaid rent: ${d.guestName} at ${d.hostName}’s`;
  return renderLayout({
    subject,
    preheader: `The rent for ${d.period} wasn’t paid.`,
    heading: d.role === 'guest' ? 'Your stay has ended' : 'The stay ended for unpaid rent',
    blocks: [
      p(
        d.role === 'guest'
          ? `Hi ${d.firstName}, the rent for ${d.period} wasn’t paid by the deadline, so your stay at ${d.listingTitle} ended on ${d.endsOn}.`
          : `Hi ${d.firstName}, ${d.guestName} didn’t pay the rent for ${d.period}, so the stay ended on ${d.endsOn}.`,
      ),
      summary(d.listingTitle, d.period, rows),
      d.role === 'guest'
        ? p(`The rent for the ${days} you stayed, ${d.fromDeposit}, came off your deposit. The rest of the deposit comes back after ${d.hostName} checks the room.`)
        : d.role === 'host'
          ? p(`You get ${d.hostAmount} for the ${days} from the deposit. The dates after ${d.endsOn} are open for new bookings.`)
          : p(`${d.hostName} gets ${d.hostAmount} from the deposit.`),
      d.stillOwed ? callout('warn', `${d.stillOwed} isn’t covered by the deposit. Our team will follow up.`) : null,
      button(d.role === 'guest' ? 'See your stay' : d.role === 'host' ? 'Open the reservation' : 'Open payouts', d.url),
    ],
    footer: d.role === 'guest' ? FOOTERS.guest : d.role === 'host' ? FOOTERS.host : FOOTERS.account,
  });
};
