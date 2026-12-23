import { b, button, callout, p, renderLayout, summary, type EmailRenderer } from './layout';
import { FOOTERS, plural } from './parts';

/** To the host: a monthly guest asks for more months. */
export const render: EmailRenderer<'stay-longer-request'> = (d) => {
  const more = plural(d.months, 'more month', 'more months');
  return renderLayout({
    subject: `${d.otherName} wants to stay ${more}`,
    preheader: `Until ${d.until}, at the same rent. Answer by ${d.answerBy}.`,
    heading: `${d.otherName} wants to stay longer`,
    blocks: [
      p(`Hi ${d.firstName}, ${d.otherName} asked to stay ${more} at ${d.listingTitle}, at the same rent and rates.`),
      summary(d.listingTitle, `Until ${d.until}`, [
        ['Ends now', d.checkOut],
        ['Would end', d.until],
        ['Your payout each month', d.monthlyPayout],
      ]),
      callout('warn', 'Answer by ', b(d.answerBy), '. If you don’t, nothing changes.'),
      button('Answer the request', d.url),
    ],
    footer: FOOTERS.host,
  });
};
