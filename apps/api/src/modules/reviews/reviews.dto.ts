import { hideReviewInputSchema, idParamSchema, listingReviewsQuerySchema, saveReviewInputSchema, submitReviewInputSchema } from '@hongwang/shared';
import { createZodDto } from 'nestjs-zod';

export class SaveReviewBody extends createZodDto(saveReviewInputSchema) {}
export class SubmitReviewBody extends createZodDto(submitReviewInputSchema) {}
export class HideReviewBody extends createZodDto(hideReviewInputSchema) {}
export class ListingReviewsQueryDto extends createZodDto(listingReviewsQuerySchema) {}
export class IdParams extends createZodDto(idParamSchema) {}
