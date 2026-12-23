import { describe, expect, it } from 'vitest';
import { findContacts, HIDDEN, maskContacts } from './mask';

const masked = (text: string) => maskContacts(text).text;

describe('maskContacts', () => {
  it.each([
    ['Call me on 081 234 5678', `Call me on ${HIDDEN}`],
    ['Call me on 081-234-5678 please', `Call me on ${HIDDEN} please`],
    ['WhatsApp +66 81 234 5678', `WhatsApp ${HIDDEN}`],
    ['0812345678', HIDDEN],
    ['landline 02 123 4567', `landline ${HIDDEN}`],
    ['0 8 1 2 3 4 5 6 7 8', HIDDEN],
    ['international +44 7911 123456', `international ${HIDDEN}`],
  ])('phone numbers: %p', (input, out) => expect(masked(input)).toBe(out));

  it.each([
    ['email me: ploy@example.com', `email me: ${HIDDEN}`],
    ['see www.ploy-rooms.co.th for photos', `see ${HIDDEN} for photos`],
    ['https://wa.me/66812345678', HIDDEN],
    ['add me line.me/ti/p/~ploy_ari', `add me ${HIDDEN}`],
  ])('emails and links: %p', (input, out) => expect(masked(input)).toBe(out));

  it.each([
    ['LINE: ploy.ari', `LINE: ${HIDDEN}`],
    ['my line id ploy_ari thanks', `my line id ${HIDDEN} thanks`],
    ['line @ployari', `line ${HIDDEN}`],
    ['IG: ploy.bkk', `IG: ${HIDDEN}`],
    ['or just message @ploy_ari', `or just message ${HIDDEN}`],
    ['LINE me: krit.bkk', `LINE me: ${HIDDEN}`],
    ['line me krit.bkk', `line me ${HIDDEN}`],
    ['my line id is ploy_ari', `my line id is ${HIDDEN}`],
    ['Facebook is: ploy.rooms', `Facebook is: ${HIDDEN}`],
  ])('LINE and social handles: %p', (input, out) => expect(masked(input)).toBe(out));

  it.each([
    ['ติดต่อได้ที่ 081-234-5678 นะคะ', `ติดต่อได้ที่ ${HIDDEN} นะคะ`],
    ['โทร ๐๘๑ ๒๓๔ ๕๖๗๘ ได้เลยครับ', `โทร ${HIDDEN} ได้เลยครับ`],
    ['ไลน์: ploy.ari นะคะ', `ไลน์: ${HIDDEN} นะคะ`],
    ['แอดไลน์มาที่ ploy_ari ได้ค่ะ', `แอดไลน์มาที่ ${HIDDEN} ได้ค่ะ`],
    ['ไอจี ploy.bkk', `ไอจี ${HIDDEN}`],
  ])('Thai text: %p', (input, out) => expect(masked(input)).toBe(out));

  it.each([
    'Is the desk big enough for two monitors?',
    'The price is ฿1,200 for 3 nights, check-in from 14:00 on 2026-12-12.',
    'Booking BK-7F3K2Q, room 1203 on floor 12, 2 guests.',
    'That is in line with the house rules.',
    'The line is long at the market, and FB is full of ads.',
    'ห้องสวยมากค่ะ เช็คอินได้กี่โมงคะ',
    'We arrive 12/12/2026 around 3pm, flight TG 661.',
  ])('leaves ordinary text alone: %p', (input) => expect(maskContacts(input)).toEqual({ text: input, masked: false }));

  it('hides several details in one message', () => {
    expect(masked('Call 081 234 5678 or email ploy@example.com, LINE: ploy.ari')).toBe(
      `Call ${HIDDEN} or email ${HIDDEN}, LINE: ${HIDDEN}`,
    );
  });

  it('finds the ranges it would hide', () => {
    const text = 'Add me on LINE @ploy.rooftop for a discount';
    const [r] = findContacts(text);
    expect(text.slice(r!.start, r!.end)).toBe('@ploy.rooftop');
    expect(findContacts('No contact details here')).toEqual([]);
  });
});
