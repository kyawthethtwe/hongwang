import { Module } from '@nestjs/common';
import { ReviewEmails } from './reviews-core';
import { ReviewSweepScheduler, ReviewsProcessor } from './reviews.processor';

/** Owner: Reviews module. Consumer for QUEUES.reviews; imported only by src/worker.module.ts. */
@Module({ providers: [ReviewEmails, ReviewsProcessor, ReviewSweepScheduler] })
export class ReviewsWorkerModule {}
