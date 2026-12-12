import { button, callout, p, renderLayout, type EmailRenderer } from './layout';
import { FOOTERS } from './parts';

/** Security notice to the host: the bank account for payouts changed. */
export const render: EmailRenderer<'payout-account-changed'> = (d) =>
  renderLayout({
    subject: 'Your payout bank account changed',
    preheader: `Payouts will go to ${d.bankName} •••• ${d.last4} once we’ve checked it.`,
    heading: 'Your bank account changed',
    blocks: [
      p(`Hi ${d.firstName}, the bank account for your payouts is now ${d.bankName} •••• ${d.last4}. We’ll check it against your ID before the next payout.`),
      callout('warn', 'Didn’t make this change? Reply to this email right away so we can hold your payouts.'),
      button('See your earnings', d.earningsUrl),
    ],
    footer: FOOTERS.host,
  });
