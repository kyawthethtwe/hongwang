import type { EmailTemplateData } from '@hongwang/shared';
import { button, p, quote, renderLayout, summary, type EmailRenderer } from './layout';
import { FOOTERS } from './parts';

type Data = EmailTemplateData['deposit-settled'];

function why(d: Data): string {
  const guest = d.role === 'guest';
  switch (d.reason) {
    case 'nothing_sent':
      return guest ? `${d.otherName} had nothing to take off.` : 'You didn’t send any damage items.';
    case 'agreed':
      return guest ? 'You agreed with the items.' : `${d.otherName} agreed with your items.`;
    case 'no_answer':
      return guest ? 'You didn’t answer in 3 days, so we settled it with the items you were sent.' : `${d.otherName} didn’t answer in 3 days, so we settled it with your items.`;
    case 'decided':
      return 'Our team looked at the items and the photos, and decided.';
  }
}

/** To both sides: the deposit is settled. */
export const render: EmailRenderer<'deposit-settled'> = (d) => {
  const guest = d.role === 'guest';
  const back = d.back ?? '฿0';
  return renderLayout({
    subject: guest ? (d.back ? `${d.back} of your deposit is on its way back` : 'Your deposit is settled') : `${d.otherName}’s deposit is settled`,
    preheader: `${why(d)} ${guest ? `Back to you: ${back}.` : d.kept ? `You get ${d.kept}.` : 'All of it goes back.'}`,
    heading: 'The deposit is settled',
    blocks: [
      p(`Hi ${d.firstName}, this is about the deposit for ${d.listingTitle}. ${why(d)}`),
      summary(d.listingTitle, `Deposit ${d.deposit}`, [
        [guest ? `To ${d.otherName}` : 'To you', d.kept ?? '฿0'],
        [guest ? 'Back to you' : `Back to ${d.otherName}`, back],
      ]),
      d.note ? quote(d.note, 'Hongwang support') : null,
      guest
        ? d.back
          ? p('It goes back the way you paid. It should arrive within 5–10 business days.')
          : null
        : d.kept
          ? p(`${d.kept} is in your next payout. There’s no host fee on it.`)
          : null,
      button(guest ? 'Open your trip' : 'Open the reservation', d.url),
    ],
    footer: guest ? FOOTERS.guest : FOOTERS.host,
  });
};
