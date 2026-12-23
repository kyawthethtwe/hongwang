import { button, callout, p, renderLayout, summary, type EmailRenderer } from './layout';
import { FOOTERS, plural, possessive } from './parts';

/** The guest gave notice to leave early: to the guest, with a copy to the host. */
export const render: EmailRenderer<'notice-given'> = (d) => {
  const guest = d.role === 'guest';
  const m = d.lastMonth;
  return renderLayout({
    subject: guest ? `Your stay now ends on ${d.moveOut}` : `${d.otherName} is moving out on ${d.moveOut}`,
    preheader: guest ? `You gave notice. It was going to end on ${d.oldMoveOut}.` : `They gave notice. The stay was going to end on ${d.oldMoveOut}.`,
    heading: guest ? 'You gave notice' : `${d.otherName} gave notice`,
    blocks: [
      p(
        guest
          ? `Hi ${d.firstName}, your stay at ${d.listingTitle} now ends on ${d.moveOut} instead of ${d.oldMoveOut}. We told ${d.otherName}.`
          : `Hi ${d.firstName}, ${d.otherName} is leaving on ${d.moveOut} instead of ${d.oldMoveOut}. You don’t need to do anything.`,
      ),
      summary(d.listingTitle, `Moving out ${d.moveOut}`, [[`Last month, ${m.period} (${plural(m.days, 'day')})`, m.paid ? `${m.amount}, paid` : m.amount]]),
      guest
        ? p(`${m.paid ? 'Your last month is already paid.' : 'The last month is charged for the days you stay.'}${d.hasDeposit ? ` After you move out, ${d.otherName} has 3 days to check the room, then we settle your deposit.` : ''}`)
        : callout('brand', `The nights from ${d.moveOut} to ${d.oldMoveOut} are open for new bookings.`),
      button(guest ? 'Open your trip' : `Open ${possessive(d.otherName)} reservation`, d.url),
    ],
    footer: guest ? FOOTERS.guest : FOOTERS.host,
  });
};
