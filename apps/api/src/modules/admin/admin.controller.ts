import type {
  AdminDisputeDetailDto,
  AdminDisputeDto,
  AdminIdentityDetailDto,
  AdminIdentityQueueItemDto,
  AdminListingDetailDto,
  AdminListingQueueItemDto,
  AdminPayoutAccountDto,
  AdminPayoutDto,
  AdminReportDetailDto,
  AdminReportDto,
  AdminSummaryDto,
  AdminUserDetailDto,
  AdminUserDto,
  AuditEntryDto,
  Page,
} from '@hongwang/shared';
import { Body, Controller, Get, Header, HttpCode, Param, Post, Query } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../../common/auth';
import { AdminAuditService } from './admin-audit.service';
import { AdminDisputesService } from './admin-disputes.service';
import { AdminIdentityService } from './admin-identity.service';
import { AdminListingsService } from './admin-listings.service';
import { AdminPayoutsService } from './admin-payouts.service';
import { AdminReportsService } from './admin-reports.service';
import { AdminUsersService } from './admin-users.service';
import {
  AdminDisputesQueryDto,
  AdminPayoutsQueryDto,
  AdminUsersQueryDto,
  AuditQueryDto,
  DecideDepositBody,
  DecideDisputeBody,
  IdParams,
  MarkPayoutFailedBody,
  MarkPayoutPaidBody,
  RejectIdentityBody,
  RejectPayoutAccountBody,
  RequestChangesBody,
  ResolveReportBody,
  SuspendUserBody,
  ThreadIdParams,
} from './admin.dto';

/** Owner: Admin module. Routes: packages/shared/src/schemas/admin.ts. Every service checks CASL. */
@Controller('admin')
export class AdminController {
  constructor(
    private readonly listings: AdminListingsService,
    private readonly users: AdminUsersService,
    private readonly reports: AdminReportsService,
    private readonly audit: AdminAuditService,
    private readonly identity: AdminIdentityService,
    private readonly payouts: AdminPayoutsService,
    private readonly disputes: AdminDisputesService,
  ) {}

  @Get('summary')
  summary(@CurrentUser() admin: AuthUser): Promise<AdminSummaryDto> {
    return this.audit.summary(admin);
  }

  @Get('identity')
  identityQueue(@CurrentUser() admin: AuthUser): Promise<AdminIdentityQueueItemDto[]> {
    return this.identity.queue(admin);
  }

  @Get('identity/:id')
  identityCheck(@CurrentUser() admin: AuthUser, @Param() { id }: IdParams): Promise<AdminIdentityDetailDto> {
    return this.identity.detail(admin, id);
  }

  @Post('identity/:id/approve')
  @HttpCode(200)
  approveIdentity(@CurrentUser() admin: AuthUser, @Param() { id }: IdParams): Promise<AdminIdentityDetailDto> {
    return this.identity.approve(admin, id);
  }

  @Post('identity/:id/reject')
  @HttpCode(200)
  rejectIdentity(@CurrentUser() admin: AuthUser, @Param() { id }: IdParams, @Body() body: RejectIdentityBody): Promise<AdminIdentityDetailDto> {
    return this.identity.reject(admin, id, body);
  }

  @Get('listings')
  listingQueue(@CurrentUser() admin: AuthUser): Promise<AdminListingQueueItemDto[]> {
    return this.listings.queue(admin);
  }

  @Get('listings/:id')
  listing(@CurrentUser() admin: AuthUser, @Param() { id }: IdParams): Promise<AdminListingDetailDto> {
    return this.listings.detail(admin, id);
  }

  @Post('listings/:id/publish')
  @HttpCode(200)
  publish(@CurrentUser() admin: AuthUser, @Param() { id }: IdParams): Promise<AdminListingDetailDto> {
    return this.listings.publish(admin, id);
  }

  @Post('listings/:id/request-changes')
  @HttpCode(200)
  requestChanges(@CurrentUser() admin: AuthUser, @Param() { id }: IdParams, @Body() body: RequestChangesBody): Promise<AdminListingDetailDto> {
    return this.listings.requestChanges(admin, id, body);
  }

  @Get('users')
  searchUsers(@CurrentUser() admin: AuthUser, @Query() { q }: AdminUsersQueryDto): Promise<AdminUserDto[]> {
    return this.users.search(admin, q);
  }

  @Get('users/:id')
  user(@CurrentUser() admin: AuthUser, @Param() { id }: IdParams): Promise<AdminUserDetailDto> {
    return this.users.detail(admin, id);
  }

  @Post('users/:id/suspend')
  @HttpCode(200)
  suspend(@CurrentUser() admin: AuthUser, @Param() { id }: IdParams, @Body() body: SuspendUserBody): Promise<AdminUserDto> {
    return this.users.suspend(admin, id, body);
  }

  @Post('users/:id/unsuspend')
  @HttpCode(200)
  unsuspend(@CurrentUser() admin: AuthUser, @Param() { id }: IdParams): Promise<AdminUserDto> {
    return this.users.unsuspend(admin, id);
  }

  @Get('reports')
  reportList(@CurrentUser() admin: AuthUser): Promise<AdminReportDto[]> {
    return this.reports.list(admin);
  }

  @Get('reports/:threadId')
  report(@CurrentUser() admin: AuthUser, @Param() { threadId }: ThreadIdParams): Promise<AdminReportDetailDto> {
    return this.reports.detail(admin, threadId);
  }

  @Post('reports/:threadId/resolve')
  @HttpCode(200)
  resolve(@CurrentUser() admin: AuthUser, @Param() { threadId }: ThreadIdParams, @Body() body: ResolveReportBody): Promise<AdminReportDto> {
    return this.reports.resolve(admin, threadId, body);
  }

  @Get('payouts')
  payoutList(@CurrentUser() admin: AuthUser, @Query() { status }: AdminPayoutsQueryDto): Promise<AdminPayoutDto[]> {
    return this.payouts.list(admin, status);
  }

  @Get('payouts/export')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="hongwang-bank-transfers.csv"')
  exportPayouts(@CurrentUser() admin: AuthUser): Promise<string> {
    return this.payouts.exportCsv(admin);
  }

  @Post('payouts/:id/mark-paid')
  @HttpCode(200)
  markPaid(@CurrentUser() admin: AuthUser, @Param() { id }: IdParams, @Body() body: MarkPayoutPaidBody): Promise<AdminPayoutDto> {
    return this.payouts.markPaid(admin, id, body);
  }

  @Post('payouts/:id/mark-failed')
  @HttpCode(200)
  markFailed(@CurrentUser() admin: AuthUser, @Param() { id }: IdParams, @Body() body: MarkPayoutFailedBody): Promise<AdminPayoutDto> {
    return this.payouts.markFailed(admin, id, body);
  }

  @Post('payouts/:id/retry')
  @HttpCode(200)
  retryPayout(@CurrentUser() admin: AuthUser, @Param() { id }: IdParams): Promise<AdminPayoutDto> {
    return this.payouts.retry(admin, id);
  }

  @Get('payout-accounts')
  payoutAccounts(@CurrentUser() admin: AuthUser): Promise<AdminPayoutAccountDto[]> {
    return this.payouts.accountList(admin);
  }

  @Post('payout-accounts/:id/verify')
  @HttpCode(200)
  verifyPayoutAccount(@CurrentUser() admin: AuthUser, @Param() { id }: IdParams): Promise<AdminPayoutAccountDto> {
    return this.payouts.verifyAccount(admin, id);
  }

  @Post('payout-accounts/:id/reject')
  @HttpCode(200)
  rejectPayoutAccount(@CurrentUser() admin: AuthUser, @Param() { id }: IdParams, @Body() body: RejectPayoutAccountBody): Promise<AdminPayoutAccountDto> {
    return this.payouts.rejectAccount(admin, id, body);
  }

  @Get('disputes')
  disputeList(@CurrentUser() admin: AuthUser, @Query() query: AdminDisputesQueryDto): Promise<AdminDisputeDto[]> {
    return this.disputes.list(admin, query.status);
  }

  @Get('disputes/:id')
  dispute(@CurrentUser() admin: AuthUser, @Param() { id }: IdParams): Promise<AdminDisputeDetailDto> {
    return this.disputes.detail(admin, id);
  }

  @Post('disputes/:id/decide')
  @HttpCode(200)
  decideDispute(@CurrentUser() admin: AuthUser, @Param() { id }: IdParams, @Body() body: DecideDisputeBody): Promise<AdminDisputeDetailDto> {
    return this.disputes.decide(admin, id, body);
  }

  @Post('disputes/:id/decide-deposit')
  @HttpCode(200)
  decideDeposit(@CurrentUser() admin: AuthUser, @Param() { id }: IdParams, @Body() body: DecideDepositBody): Promise<AdminDisputeDetailDto> {
    return this.disputes.decideDeposit(admin, id, body);
  }

  @Get('audit')
  auditLog(@CurrentUser() admin: AuthUser, @Query() query: AuditQueryDto): Promise<Page<AuditEntryDto>> {
    return this.audit.list(admin, query);
  }
}
