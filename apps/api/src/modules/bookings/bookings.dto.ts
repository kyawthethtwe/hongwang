import {
  cancelBookingInputSchema,
  createBookingInputSchema,
  createMonthlyBookingInputSchema,
  idParamSchema,
  monthlyQuoteInputSchema,
  myBookingsQuerySchema,
  offerInputSchema,
  quoteInputSchema,
  rejectBookingInputSchema,
} from '@hongwang/shared';
import { createZodDto } from 'nestjs-zod';

export class QuoteBody extends createZodDto(quoteInputSchema) {}
export class CreateBookingBody extends createZodDto(createBookingInputSchema) {}
export class MonthlyQuoteBody extends createZodDto(monthlyQuoteInputSchema) {}
export class CreateMonthlyBookingBody extends createZodDto(createMonthlyBookingInputSchema) {}
export class MyBookingsQueryDto extends createZodDto(myBookingsQuerySchema) {}
export class OfferBody extends createZodDto(offerInputSchema) {}
export class RejectBookingBody extends createZodDto(rejectBookingInputSchema) {}
export class CancelBookingBody extends createZodDto(cancelBookingInputSchema) {}
export class BookingIdParams extends createZodDto(idParamSchema) {}
