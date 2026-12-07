import { Module } from '@nestjs/common';
import { ListingsModule } from '../listings/listings.module';
import { UsersModule } from '../users/users.module';
import { AdminAuditService } from './admin-audit.service';
import { AdminIdentityService } from './admin-identity.service';
import { AdminListingsService } from './admin-listings.service';
import { AdminReportsService } from './admin-reports.service';
import { AdminUsersService } from './admin-users.service';
import { AdminController } from './admin.controller';

/** Owner: Admin module. Trust and safety console (design D1); every action is audit-logged. */
@Module({
  imports: [ListingsModule, UsersModule],
  controllers: [AdminController],
  providers: [AdminListingsService, AdminUsersService, AdminReportsService, AdminAuditService, AdminIdentityService],
})
export class AdminModule {}
