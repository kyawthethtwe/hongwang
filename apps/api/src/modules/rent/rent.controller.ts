import type { RentIntentDto, RentScheduleDto } from '@hongwang/shared';
import { Body, Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../../common/auth';
import { RentAutopayBody, RentBookingParams, RentIntentBody, RentMonthParams } from './rent.dto';
import { RentService } from './rent.service';

/** Owner: Bookings & Payments module. Routes: packages/shared/src/schemas/rent.ts. */
@Controller('bookings/:id/rent')
export class RentController {
  constructor(private readonly rent: RentService) {}

  @Get()
  schedule(@CurrentUser() user: AuthUser, @Param() params: RentBookingParams): Promise<RentScheduleDto> {
    return this.rent.schedule(user, params.id);
  }

  @Patch('autopay')
  autopay(@CurrentUser() user: AuthUser, @Param() params: RentBookingParams, @Body() body: RentAutopayBody): Promise<RentScheduleDto> {
    return this.rent.setAutopay(user, params.id, body.autopay);
  }

  @Post(':seq/intent')
  @HttpCode(200)
  intent(@CurrentUser() user: AuthUser, @Param() params: RentMonthParams, @Body() body: RentIntentBody): Promise<RentIntentDto> {
    return this.rent.createIntent(user, params.id, params.seq, body.method ?? 'card');
  }

  /** Dev only (no STRIPE_SECRET_KEY, NODE_ENV !== 'production'). */
  @Post(':seq/simulate')
  @HttpCode(200)
  simulate(@CurrentUser() user: AuthUser, @Param() params: RentMonthParams): Promise<RentScheduleDto> {
    return this.rent.simulate(user, params.id, params.seq);
  }
}
