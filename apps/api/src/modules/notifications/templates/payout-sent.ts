import { button, note, p, renderLayout, summary, type EmailRenderer } from './layout';
import { FOOTERS } from './parts';

/** To the host when an admin records the bank transfer. */
export const render: EmailRenderer<'payout-sent'> = (d) =>
  renderLayout({
    subject: `We sent you ${d.amount}`,
    preheader: `${d.amount} is on its way to your ${d.bankName} account •••• ${d.last4}.`,
    heading: 'Your payout is on its way',
    blocks: [
      p(`Hi ${d.firstName}, we sent ${d.amount} to your ${d.bankName} account ending ${d.last4}.`),
      summary(d.stays, `Transfer reference ${d.reference}`, [
        ['Amount', d.amount],
        ['Bank', `${d.bankName} •••• ${d.last4}`],
      ]),
      note('It usually reaches your bank within 1–2 business days.'),
      button('See your earnings', d.earningsUrl),
    ],
    footer: FOOTERS.host,
  });
