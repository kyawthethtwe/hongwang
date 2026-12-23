import { button, note, p, renderLayout, type EmailRenderer } from './layout';

/** Asks for a review when the stay ends, and again 3 days before the window closes. */
export const render: EmailRenderer<'review-reminder'> = (d) => {
  const what = d.role === 'guest' ? `your stay at ${d.listingTitle}` : `${d.otherName} as a guest`;
  const closing = d.kind === 'closing';
  return renderLayout({
    subject: closing ? `Last few days to review ${d.otherName}` : d.role === 'guest' ? `How was ${d.listingTitle}?` : `How was ${d.otherName}?`,
    preheader: `Reviews close on ${d.lastDay}.`,
    heading: closing ? 'Your review window is closing' : d.role === 'guest' ? 'How was your stay?' : 'How was your guest?',
    blocks: [
      p(`Hi ${d.firstName}, tell us about ${what}. It takes about two minutes.`),
      p(`Reviews are double-blind: ${d.otherName} won’t see yours until they’ve reviewed you too, or until ${d.lastDay}.`),
      button('Write a review', d.reviewUrl),
      note(`You can write or edit it until ${d.lastDay}.`),
    ],
    footer: 'You can turn off reminders in your account’s notification settings.',
  });
};
