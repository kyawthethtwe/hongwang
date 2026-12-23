import { z } from 'zod';

/**
 * Receipts contract. Owner: Bookings & Payments module. The guest who paid, and admins.
 *
 *   GET /bookings/:id/receipts/:seq   -   -> ReceiptLinkDto
 *
 * One receipt per payment: seq 1 is the checkout payment, later ones are the months of a monthly
 * stay. The PDF shows refunds made so far. Errors: 404 when nothing was paid, 403 for the host.
 */
export const receiptParamsSchema = z.object({ id: z.uuid(), seq: z.coerce.number().int().min(1).max(12) });
export type ReceiptParams = z.infer<typeof receiptParamsSchema>;

export interface ReceiptLinkDto {
  /** 'BK-7F3K2Q-1' */
  number: string;
  /** Downloads the PDF; works for 5 minutes. */
  url: string;
}
