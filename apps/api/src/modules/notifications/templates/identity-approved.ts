import { button, p, renderLayout, type EmailRenderer } from './layout';
import { FOOTERS } from './parts';

/** To the host when an admin approves their ID. */
export const render: EmailRenderer<'identity-approved'> = (d) =>
  renderLayout({
    subject: 'Your identity is verified',
    preheader: 'Your listings can go live once they pass review.',
    heading: 'You’re verified',
    blocks: [
      p(`Hi ${d.firstName}, we’ve checked your ID and you’re all set. Your listings can go live as soon as they pass review.`),
      p('We’ll delete the photos you sent within 90 days.'),
      button('Go to your listings', d.listingsUrl),
    ],
    footer: FOOTERS.host,
  });
