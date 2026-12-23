import type { ReceiptDetails } from '../../database/schema/receipts';
import { receiptDetails, type ReceiptSource } from './receipt-details';
import { receiptDocument, renderReceipt } from './receipt-pdf';

const nights = ['2026-12-12', '2026-12-13', '2026-12-14'].map((date) => ({ date, price: 120_000 }));
const nightly: ReceiptSource = {
  payment: { amount: 429_000, method: 'card', last4: '4242', paidAt: new Date('2026-12-10T07:07:00Z'), createdAt: new Date('2026-12-10T07:02:00Z') },
  booking: {
    ref: 'BK-7F3K2Q',
    stayType: 'nightly',
    checkIn: '2026-12-12',
    checkOut: '2026-12-15',
    nightlyPrices: nights,
    nightsSubtotal: 360_000,
    offerDiscount: 0,
  weeklyDiscount: 0,
    cleaningFee: 30_000,
    serviceFee: 39_000,
    monthlyRent: null,
    deposit: 0,
  },
  month: null,
  listing: { title: 'Sunny studio near BTS Ari', area: 'Ari', province: 'Bangkok' },
  guest: { firstName: 'Daniel', lastName: 'M' },
};
const monthly: ReceiptSource = {
  ...nightly,
  payment: { ...nightly.payment, amount: 5_400_000, method: 'promptpay', last4: null },
  booking: { ...nightly.booking, stayType: 'monthly', checkIn: '2027-01-15', checkOut: '2027-04-15', nightlyPrices: [], monthlyRent: 1_800_000, deposit: 3_600_000 },
};

const amounts = (d: ReceiptDetails) => d.lines.map((l) => [l.label, l.amount]);
const sum = (d: ReceiptDetails) => d.lines.reduce((n, l) => n + l.amount, 0);

describe('receiptDetails', () => {
  it('a nightly stay: the price lines add up to what was paid', () => {
    const d = receiptDetails(nightly, true);
    expect(amounts(d)).toEqual([
      ['฿1,200 × 3 nights', 360_000],
      ['Cleaning fee', 30_000],
      ['Service fee', 39_000],
    ]);
    expect(sum(d)).toBe(d.total);
    expect(d).toMatchObject({ guestName: 'Daniel M', area: 'Ari, Bangkok', paidWith: 'Card •••• 4242', period: { kind: 'stay', start: '2026-12-12', end: '2026-12-15' }, test: true });
  });

  it('a monthly stay: the deposit has its own line, and later months are rent only', () => {
    const first = receiptDetails(monthly, false);
    expect(amounts(first)).toEqual([
      ['Rent, Jan 15 – Feb 15', 1_800_000],
      ['Deposit, held until you move out', 3_600_000],
    ]);
    expect(sum(first)).toBe(first.total);
    expect(first).toMatchObject({ paidWith: 'PromptPay', period: { kind: 'month' } });

    const second = receiptDetails({ ...monthly, payment: { ...monthly.payment, amount: 1_800_000 }, month: { periodStart: '2027-02-15', periodEnd: '2027-03-15' } }, false);
    expect(amounts(second)).toEqual([['Rent, Feb 15 – Mar 15', 1_800_000]]);
  });
});

describe('the PDF', () => {
  const text = (r: Parameters<typeof receiptDocument>[0]) => JSON.stringify(receiptDocument(r).content);

  it('shows the number, the time in Bangkok and the test notice', () => {
    const page = text({ number: 'BK-7F3K2Q-1', details: receiptDetails(nightly, true), refund: null });
    expect(page).toContain('BK-7F3K2Q-1');
    expect(page).toContain('Dec 10, 2026, 14:07');
    expect(page).toContain('No real money was charged');
    expect(page).toContain('not a tax invoice');
    expect(page).not.toContain('Refunded');
    expect(text({ number: 'BK-7F3K2Q-1', details: receiptDetails(nightly, false), refund: null })).not.toContain('Test payment');
  });

  it('shows a refund and what is left', () => {
    const page = text({ number: 'BK-7F3K2Q-1', details: receiptDetails(nightly, true), refund: { amount: 210_000, at: new Date('2026-12-10T18:00:00Z') } });
    expect(page).toContain('Refunded, Dec 11, 2026');
    expect(page).toContain('−฿2,100');
    expect(page).toContain('฿2,190');
  });

  it('renders a one-page PDF, with Thai names too', async () => {
    const details = receiptDetails({ ...nightly, guest: { firstName: 'ปิ่นเกล้า', lastName: 'น้ำผึ้ง' } }, true);
    const pdf = await renderReceipt({ number: 'BK-7F3K2Q-1', details, refund: null });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(1);
  });
});
