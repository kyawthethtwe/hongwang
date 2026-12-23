import { disputeUploadInputSchema, idParamSchema, openDisputeInputSchema, type BookingDto, type UploadTarget } from '@hongwang/shared';
import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { createZodDto } from 'nestjs-zod';
import { CurrentUser, type AuthUser } from '../../common/auth';
import { DisputesService } from './disputes.service';

class BookingIdParams extends createZodDto(idParamSchema) {}
class DisputeUploadDto extends createZodDto(disputeUploadInputSchema) {}
class OpenDisputeDto extends createZodDto(openDisputeInputSchema) {}

/** Owner: Disputes module. Routes: packages/shared/src/schemas/disputes.ts. */
@Controller('bookings/:id/dispute')
export class DisputesController {
  constructor(private readonly disputes: DisputesService) {}

  @Post('upload-url')
  @HttpCode(200)
  uploadUrl(@CurrentUser() user: AuthUser, @Param() { id }: BookingIdParams, @Body() body: DisputeUploadDto): Promise<UploadTarget> {
    return this.disputes.uploadTarget(user, id, body);
  }

  @Post()
  @HttpCode(200)
  open(@CurrentUser() user: AuthUser, @Param() { id }: BookingIdParams, @Body() body: OpenDisputeDto): Promise<BookingDto> {
    return this.disputes.open(user, id, body);
  }
}
