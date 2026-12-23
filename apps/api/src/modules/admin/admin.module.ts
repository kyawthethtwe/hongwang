import { Module } from '@nestjs/common';
import { DisputesCoreModule } from '../disputes/disputes-core.module';
import { ListingsModule } from '../listings/listings.module';
import { MoveOutCoreModule } from '../move-out/move-out-core.module';
import { PayoutsCoreModule } from '../payouts/payouts-core.module';
import { UsersModule } from '../users/users.module';
import { AdminAuditService } from './admin-audit.service';
import { AdminDisputesService } from './admin-disputes.service';
import { AdminIdentityService } from './admin-identity.service';
import { AdminListingsService } from './admin-listings.service';
import { AdminPayoutsService } from './admin-payouts.service';
import { AdminReportsService } from './admin-reports.service';
import { AdminUsersService } from './admin-users.service';
import { AdminController } from './admin.controller';

/** Owner: Admin module. Trust and safety console (design D1); every action is audit-logged. */
@Module({
  imports: [ListingsModule, UsersModule, PayoutsCoreModule, DisputesCoreModule, MoveOutCoreModule],
  controllers: [AdminController],
  providers: [AdminListingsService, AdminUsersService, AdminReportsService, AdminAuditService, AdminIdentityService, AdminPayoutsService, AdminDisputesService],
})
export class AdminModule {}
