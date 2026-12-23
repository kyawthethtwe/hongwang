import { button, p, renderLayout, summary, type EmailRenderer } from './layout';
import { plural } from './parts';

/** Saved rooms that got cheaper (the daily check, at most one a day). */
export const render: EmailRenderer<'price-drops'> = (d) => {
  const [first] = d.rooms;
  const one = d.rooms.length === 1 && first;
  return renderLayout({
    subject: one ? `${first.title} is now ${first.now} a night` : `${plural(d.rooms.length, 'saved room')} got cheaper`,
    preheader: one ? `It was ${first.before}.` : d.rooms.map((r) => `${r.title}: ${r.now}`).join(', '),
    heading: one ? 'A room you saved got cheaper' : 'Rooms you saved got cheaper',
    blocks: [
      p(`Hi ${d.firstName}, the price per night went down:`),
      ...d.rooms.flatMap((r) => [
        summary(r.title, r.area, [
          ['Before', r.before],
          ['Now', r.now],
        ]),
        button(one ? 'See the room' : `See ${r.title}`, r.url),
      ]),
      p('Prices can differ on some dates.'),
      button('All your saved rooms', d.savedUrl),
    ],
    footer: 'You can turn off emails about saved rooms in your account’s notification settings.',
  });
};
