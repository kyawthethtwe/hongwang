import type { ListingReviewsDto, ReviewStateDto } from '@hongwang/shared';
import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { CurrentUser, OptionalAuth, type AuthUser } from '../../common/auth';
import { HideReviewBody, IdParams, ListingReviewsQueryDto, SaveReviewBody, SubmitReviewBody } from './reviews.dto';
import { ReviewsService } from './reviews.service';

/** Owner: Reviews module. Routes: packages/shared/src/schemas/reviews.ts. */
@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get('bookings/:id/review')
  state(@CurrentUser() user: AuthUser, @Param() { id }: IdParams): Promise<ReviewStateDto> {
    return this.reviews.state(user, id);
  }

  @Put('bookings/:id/review')
  save(@CurrentUser() user: AuthUser, @Param() { id }: IdParams, @Body() body: SaveReviewBody): Promise<ReviewStateDto> {
    return this.reviews.save(user, id, body);
  }

  @Post('bookings/:id/review/submit')
  @HttpCode(200)
  submit(@CurrentUser() user: AuthUser, @Param() { id }: IdParams, @Body() body: SubmitReviewBody): Promise<ReviewStateDto> {
    return this.reviews.submit(user, id, body);
  }

  @OptionalAuth()
  @Get('listings/:id/reviews')
  listingReviews(@CurrentUser() user: AuthUser | undefined, @Param() { id }: IdParams, @Query() query: ListingReviewsQueryDto): Promise<ListingReviewsDto> {
    return this.reviews.listingReviews(user, id, query);
  }

  @Post('reviews/:id/hide')
  @HttpCode(204)
  async hide(@CurrentUser() user: AuthUser, @Param() { id }: IdParams, @Body() body: HideReviewBody): Promise<void> {
    await this.reviews.hide(user, id, body);
  }
}
