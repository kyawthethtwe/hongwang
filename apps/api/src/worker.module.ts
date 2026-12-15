import { Module } from '@nestjs/common';
import { CoreModule } from './core.module';
import { BookingsWorkerModule } from './modules/bookings/bookings.worker.module';
import { IdentityWorkerModule } from './modules/identity/identity.worker.module';
import { MessagesWorkerModule } from './modules/messages/messages.worker.module';
import { PayoutsWorkerModule } from './modules/payouts/payouts.worker.module';
import { RentWorkerModule } from './modules/rent/rent.worker.module';
import { ReviewsWorkerModule } from './modules/reviews/reviews.worker.module';
import { NotificationsWorkerModule } from './modules/notifications/notifications.worker.module';

/** Worker entrypoint (src/worker.ts): BullMQ consumers only, no HTTP. */
@Module({
  imports: [CoreModule, BookingsWorkerModule, NotificationsWorkerModule, MessagesWorkerModule, ReviewsWorkerModule, IdentityWorkerModule, PayoutsWorkerModule, RentWorkerModule],
})
export class WorkerModule {}
