import { button, p, quote, renderLayout, type EmailRenderer } from './layout';
import { FOOTERS } from './parts';

/** To the host when an admin sends a listing back with changes to make. */
export const render: EmailRenderer<'listing-changes-requested'> = (d) =>
  renderLayout({
    subject: `A few changes before ${d.listingTitle} goes live`,
    preheader: d.message,
    heading: 'Your listing needs a few changes',
    blocks: [
      p(`Hi ${d.firstName}, we reviewed ${d.listingTitle} and it’s almost ready. Our team asked for these changes:`),
      quote(d.message, 'Hongwang trust and safety'),
      p('Make the changes and submit the listing again. We’ll review it within a day.'),
      button('Edit your listing', d.editUrl),
    ],
    footer: FOOTERS.host,
  });
