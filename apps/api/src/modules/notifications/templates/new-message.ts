import { button, note, p, quote, renderLayout, type EmailRenderer } from './layout';
import { plural } from './parts';

/** Unread messages in a thread (messages worker). */
export const render: EmailRenderer<'new-message'> = (d) =>
  renderLayout({
    subject: `${d.senderName} sent you a message`,
    preheader: d.preview,
    heading: `New message from ${d.senderName}`,
    blocks: [
      p(
        d.unreadCount > 1
          ? `Hi ${d.firstName}, you have ${plural(d.unreadCount, 'unread message')} about ${d.listingTitle}. The latest:`
          : `Hi ${d.firstName}, ${d.senderName} wrote to you about ${d.listingTitle}:`,
      ),
      quote(d.preview, d.senderName),
      button('Reply', d.threadUrl),
      note('Phone numbers, emails and LINE IDs stay hidden until a booking is confirmed.'),
    ],
    footer: 'You can turn off message emails in your account’s notification settings.',
  });
