import { button, p, quote, renderLayout, type EmailRenderer } from './layout';
import { FOOTERS } from './parts';

/** To the host when their bank details were rejected or a transfer came back. */
export const render: EmailRenderer<'payout-problem'> = (d) => {
  const failed = d.kind === 'transfer_failed';
  return renderLayout({
    subject: failed ? 'We couldn’t send your payout' : 'Please check your bank details',
    preheader: d.reason,
    heading: failed ? 'Your payout came back' : 'Your bank details need a fix',
    blocks: [
      p(
        failed
          ? `Hi ${d.firstName}, the bank sent back your payout of ${d.amount ?? 'your earnings'}. It’s safe with us and we’ll send it again once your details are right.`
          : `Hi ${d.firstName}, we couldn’t confirm the bank account for your payouts, so we’re holding them for now.`,
      ),
      quote(d.reason, 'Hongwang payouts'),
      p('Check that the account name matches your ID and the number is right, then save it again.'),
      button('Update bank details', d.earningsUrl),
    ],
    footer: FOOTERS.host,
  });
};
