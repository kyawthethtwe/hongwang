import { button, p, quote, renderLayout, type EmailRenderer } from './layout';
import { FOOTERS } from './parts';

/** To the host when an admin rejects their ID: retake the photos, or wait for the trust team (fraud). */
export const render: EmailRenderer<'identity-rejected'> = (d) =>
  renderLayout({
    subject: d.canRetry ? 'Please retake your ID photos' : 'About your identity check',
    preheader: d.reason,
    heading: d.canRetry ? 'We need new photos of your ID' : 'We couldn’t verify your ID',
    blocks: [
      p(`Hi ${d.firstName}, we couldn’t finish your identity check. ${d.reason}`),
      ...(d.message ? [quote(d.message, 'Hongwang trust and safety')] : []),
      p(d.canRetry ? 'It only takes a few minutes. Your listings can go live once your ID is verified.' : 'You don’t need to do anything for now.'),
      button(d.canRetry ? 'Retake the photos' : 'See your identity check', d.retakeUrl),
    ],
    footer: FOOTERS.host,
  });
