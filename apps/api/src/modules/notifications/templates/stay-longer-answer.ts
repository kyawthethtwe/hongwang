import { button, p, renderLayout, summary, type EmailRenderer } from './layout';
import { FOOTERS, plural } from './parts';

/** To the guest: the host's answer to staying longer, or none in 24 hours. */
export const render: EmailRenderer<'stay-longer-answer'> = (d) => {
  const accepted = d.answer === 'accepted';
  const more = plural(d.months, 'more month', 'more months');
  return renderLayout({
    subject: accepted ? `You’re staying until ${d.until}` : `Your stay still ends on ${d.checkOut}`,
    preheader: accepted
      ? `${d.otherName} accepted ${more} at the same rent.`
      : d.answer === 'declined'
        ? `${d.otherName} can’t host you for ${more}.`
        : `${d.otherName} didn’t answer in 24 hours.`,
    heading: accepted ? `${d.otherName} accepted` : d.answer === 'declined' ? `${d.otherName} can’t extend your stay` : `${d.otherName} didn’t answer in time`,
    blocks: [
      p(
        accepted
          ? `Hi ${d.firstName}, your stay at ${d.listingTitle} is ${more} longer, at the same rent. We send each month’s rent notice 7 days before it’s due.`
          : `Hi ${d.firstName}, nothing changes: your stay at ${d.listingTitle} ends on ${d.checkOut}. You can ask again up to 7 days before you move out.`,
      ),
      summary(d.listingTitle, accepted ? `Until ${d.until}` : `Until ${d.checkOut}`, []),
      button('Open your trip', d.url),
    ],
    footer: FOOTERS.guest,
  });
};
