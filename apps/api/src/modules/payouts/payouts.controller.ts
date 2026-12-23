import { payoutAccountInputSchema, type EarningsDto, type PayoutAccountDto } from '@hongwang/shared';
import { Body, Controller, Get, Header, Put } from '@nestjs/common';
import { createZodDto } from 'nestjs-zod';
import { CurrentUser, type AuthUser } from '../../common/auth';
import { EarningsService } from './earnings.service';
import { PayoutAccounts } from './payout-accounts.service';

class PayoutAccountBody extends createZodDto(payoutAccountInputSchema) {}

/** Contract: packages/shared/src/schemas/payouts.ts (host side; admin routes are in AdminController). */
@Controller('host')
export class PayoutsController {
  constructor(
    private readonly earningsService: EarningsService,
    private readonly accounts: PayoutAccounts,
  ) {}

  @Get('earnings')
  earnings(@CurrentUser() user: AuthUser): Promise<EarningsDto> {
    return this.earningsService.earnings(user);
  }

  @Get('earnings/export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="hongwang-payouts.csv"')
  exportEarnings(@CurrentUser() user: AuthUser): Promise<string> {
    return this.earningsService.exportCsv(user);
  }

  @Put('payout-account')
  saveAccount(@CurrentUser() user: AuthUser, @Body() body: PayoutAccountBody): Promise<PayoutAccountDto> {
    return this.accounts.save(user, body);
  }
}
