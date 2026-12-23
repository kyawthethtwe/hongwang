import type { MoveOutDto, UploadTarget } from '@hongwang/shared';
import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../../common/auth';
import { DepositUploadBody, DisputeDepositBody, GiveNoticeBody, MoveOutParams, SendDepositItemsBody, StayLongerBody } from './move-out.dto';
import { MoveOutService } from './move-out.service';

/** Owner: Bookings & Payments module. Routes: packages/shared/src/schemas/move-out.ts. */
@Controller('bookings/:id')
export class MoveOutController {
  constructor(private readonly moveOut: MoveOutService) {}

  @Get('move-out')
  view(@CurrentUser() user: AuthUser, @Param() { id }: MoveOutParams): Promise<MoveOutDto> {
    return this.moveOut.view(user, id);
  }

  @Post('move-out/notice')
  @HttpCode(200)
  notice(@CurrentUser() user: AuthUser, @Param() { id }: MoveOutParams, @Body() body: GiveNoticeBody): Promise<MoveOutDto> {
    return this.moveOut.giveNotice(user, id, body);
  }

  @Post('move-out/longer')
  @HttpCode(200)
  longer(@CurrentUser() user: AuthUser, @Param() { id }: MoveOutParams, @Body() body: StayLongerBody): Promise<MoveOutDto> {
    return this.moveOut.askLonger(user, id, body);
  }

  @Post('move-out/longer/accept')
  @HttpCode(200)
  accept(@CurrentUser() user: AuthUser, @Param() { id }: MoveOutParams): Promise<MoveOutDto> {
    return this.moveOut.acceptLonger(user, id);
  }

  @Post('move-out/longer/decline')
  @HttpCode(200)
  decline(@CurrentUser() user: AuthUser, @Param() { id }: MoveOutParams): Promise<MoveOutDto> {
    return this.moveOut.declineLonger(user, id);
  }

  @Post('deposit/upload-url')
  @HttpCode(200)
  uploadUrl(@CurrentUser() user: AuthUser, @Param() { id }: MoveOutParams, @Body() body: DepositUploadBody): Promise<UploadTarget> {
    return this.moveOut.uploadTarget(user, id, body);
  }

  @Post('deposit/items')
  @HttpCode(200)
  items(@CurrentUser() user: AuthUser, @Param() { id }: MoveOutParams, @Body() body: SendDepositItemsBody): Promise<MoveOutDto> {
    return this.moveOut.sendItems(user, id, body);
  }

  @Post('deposit/agree')
  @HttpCode(200)
  agree(@CurrentUser() user: AuthUser, @Param() { id }: MoveOutParams): Promise<MoveOutDto> {
    return this.moveOut.agreeDeposit(user, id);
  }

  @Post('deposit/dispute')
  @HttpCode(200)
  dispute(@CurrentUser() user: AuthUser, @Param() { id }: MoveOutParams, @Body() body: DisputeDepositBody): Promise<MoveOutDto> {
    return this.moveOut.disputeDeposit(user, id, body);
  }
}
