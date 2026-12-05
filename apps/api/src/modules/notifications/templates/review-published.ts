import { button, p, renderLayout, type EmailRenderer } from './layout';
import { FOOTERS } from './parts';

/** Reviews for a stay are now visible (both submitted, or the window closed). */
export const render: EmailRenderer<'review-published'> = (d) =>
  renderLayout({
    subject: `Reviews for ${d.listingTitle} are live`,
    preheader: `See what ${d.otherName} wrote.`,
    heading: 'Your reviews are live',
    blocks: [p(`Hi ${d.firstName}, the reviews for ${d.listingTitle} are now visible. See what ${d.otherName} wrote.`), button('Read the reviews', d.reviewUrl)],
    footer: FOOTERS.account,
  });
