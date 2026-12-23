import { Module } from '@nestjs/common';
import { Receipts } from './receipts.service';

/** Owner: Bookings & Payments module. Receipts, shared by Payments, Rent, the route and the email worker. */
@Module({ providers: [Receipts], exports: [Receipts] })
export class ReceiptsCoreModule {}
