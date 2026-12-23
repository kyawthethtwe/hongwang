import { formatTHB, PLATFORM_TIMEZONE, type IsoDate, type Satang } from '@hongwang/shared';
import pdfmake from 'pdfmake';
import type { Content, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import type { ReceiptDetails } from '../../database/schema/receipts';

export interface ReceiptPdf {
  number: string;
  details: ReceiptDetails;
  /** All refunds of this payment so far; `at` is the latest one. */
  refund: { amount: Satang; at: Date } | null;
}

/** One font with Latin, Thai and the baht sign. */
const FONTS = {
  Sarabun: {
    normal: require.resolve('@expo-google-fonts/sarabun/400Regular/Sarabun_400Regular.ttf'),
    bold: require.resolve('@expo-google-fonts/sarabun/600SemiBold/Sarabun_600SemiBold.ttf'),
  },
};
const FONT_FILES = new Set<string>(Object.values(FONTS.Sarabun));

pdfmake.setFonts(FONTS);
// Receipts load nothing but the fonts.
pdfmake.setUrlAccessPolicy(() => false);
pdfmake.setLocalAccessPolicy((path) => FONT_FILES.has(path));

const MUTED = '#5A6664';
const LINE = '#D5D9D4';

const dayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const momentDayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: PLATFORM_TIMEZONE });
const timeFmt = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: PLATFORM_TIMEZONE });

const day = (d: IsoDate) => dayFmt.format(new Date(`${d}T00:00:00Z`));

const fact = (label: string, value: string): Content => ({ stack: [{ text: label, color: MUTED }, value], margin: [0, 0, 0, 10] });

const row = (label: string, amount: Satang, bold = false): TableCell[] => [
  { text: label, bold },
  { text: formatTHB(amount), bold, alignment: 'right', noWrap: true },
];

/** Owner: Bookings & Payments module. The one-page receipt. */
export function receiptDocument({ number, details: d, refund }: ReceiptPdf): TDocumentDefinitions {
  const paidAt = new Date(d.paidAt);
  const rows = [
    ...d.lines.map((l) => row(l.label, l.amount)),
    row('Paid', d.total, true),
    ...(refund ? [row(`Refunded, ${momentDayFmt.format(refund.at)}`, -refund.amount), row('Paid after refund', d.total - refund.amount, true)] : []),
  ];
  const ruled = new Set([0, d.lines.length, rows.length, ...(refund ? [rows.length - 1] : [])]);
  return {
    info: { title: `Receipt ${number}`, author: 'Hongwang' },
    pageSize: 'A4',
    pageMargins: [56, 56, 56, 56],
    defaultStyle: { font: 'Sarabun', fontSize: 11 },
    content: [
      {
        columns: [
          [{ text: 'Hongwang', fontSize: 20, bold: true }, { text: 'Payment receipt', color: MUTED }],
          [
            { text: number, bold: true, fontSize: 13, alignment: 'right', margin: [0, 5, 0, 0] },
            { text: `${momentDayFmt.format(paidAt)}, ${timeFmt.format(paidAt)}`, color: MUTED, alignment: 'right' },
          ],
        ],
        margin: [0, 0, 0, 20],
      },
      ...(d.test
        ? [
            {
              table: { widths: ['*'], body: [[{ text: 'Test payment. No real money was charged.', color: '#6B4A00', fillColor: '#FBF0D6', margin: [8, 5, 8, 5] }]] },
              layout: 'noBorders',
              margin: [0, 0, 0, 20],
            } satisfies Content,
          ]
        : []),
      {
        columns: [
          [fact('Paid by', d.guestName), fact('Stay', `${d.listingTitle}\n${d.area}`)],
          [fact('Paid with', d.paidWith), fact(d.period.kind === 'month' ? 'Month' : 'Dates', `${day(d.period.start)} – ${day(d.period.end)}`), fact('Booking', d.ref)],
        ],
        columnGap: 24,
        margin: [0, 0, 0, 12],
      },
      {
        table: { widths: ['*', 'auto'], body: rows },
        layout: {
          hLineWidth: (i: number) => (ruled.has(i) ? 0.75 : 0),
          vLineWidth: () => 0,
          hLineColor: () => LINE,
          paddingLeft: () => 0,
          paddingRight: () => 0,
          paddingTop: () => 6,
          paddingBottom: () => 6,
        },
      },
      { text: 'This is a payment receipt, not a tax invoice.', color: MUTED, margin: [0, 20, 0, 0] },
    ],
  };
}

export const renderReceipt = (r: ReceiptPdf): Promise<Buffer> => pdfmake.createPdf(receiptDocument(r)).getBuffer();
