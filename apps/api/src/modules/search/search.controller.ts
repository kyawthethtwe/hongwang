import type { AreaDto, PlaceDto, SearchResultDto, SitemapRoomDto } from '@hongwang/shared';
import { Controller, Get, Query } from '@nestjs/common';
import { OptionalAuth, Public } from '../../common/auth';
import { PlacesQueryDto, SearchQueryDto } from './dto';
import { SearchService } from './search.service';

@Controller('search')
export class SearchController {
  constructor(private readonly search: SearchService) {}

  /** GET /search: map box, place, dates, guests and filters -> one page of ListingSummaryDto. */
  @OptionalAuth()
  @Get()
  find(@Query() query: SearchQueryDto): Promise<SearchResultDto> {
    return this.search.search(query);
  }

  /** GET /search/places?q=: built-in Bangkok neighbourhoods for the "Where" field. */
  @OptionalAuth()
  @Get('places')
  places(@Query() query: PlacesQueryDto): PlaceDto[] {
    return this.search.places(query.q);
  }

  /** GET /search/areas: neighbourhoods that have rooms, for the home page, area pages and the sitemap. */
  @Public()
  @Get('areas')
  areas(): Promise<AreaDto[]> {
    return this.search.areas();
  }

  /** GET /search/sitemap: every published room, newest change first. */
  @Public()
  @Get('sitemap')
  sitemap(): Promise<SitemapRoomDto[]> {
    return this.search.sitemap();
  }
}
