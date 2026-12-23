import { Module } from '@nestjs/common';
import { MoveOutCoreModule } from './move-out-core.module';
import { MoveOutController } from './move-out.controller';
import { MoveOutService } from './move-out.service';

/** Owner: Bookings & Payments module. Leaving early, staying longer and the deposit (M5 batch 3). */
@Module({
  imports: [MoveOutCoreModule],
  controllers: [MoveOutController],
  providers: [MoveOutService],
  exports: [MoveOutService],
})
export class MoveOutModule {}
