import { Module } from '@nestjs/common';
import { ReviewEmails } from './reviews-core';
import { ReviewsController } from './reviews.controller';
import { ReviewsService } from './reviews.service';

/** Owner: Reviews module. Double-blind reviews (B4); window jobs run in reviews.worker.module.ts. */
@Module({
  controllers: [ReviewsController],
  providers: [ReviewsService, ReviewEmails],
})
export class ReviewsModule {}
