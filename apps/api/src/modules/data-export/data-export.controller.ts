import type { DataExportDto, DataExportLinkDto } from '@hongwang/shared';
import { Controller, Get, Post } from '@nestjs/common';
import { CurrentUser, type AuthUser } from '../../common/auth';
import { DataExportsService } from './data-export.service';

/** Contract: packages/shared/src/schemas/data-export.ts */
@Controller('users/me/data-export')
export class DataExportController {
  constructor(private readonly exports: DataExportsService) {}

  @Get()
  latest(@CurrentUser() user: AuthUser): Promise<DataExportDto | null> {
    return this.exports.latest(user.id);
  }

  @Post()
  request(@CurrentUser() user: AuthUser): Promise<DataExportDto> {
    return this.exports.request(user.id);
  }

  @Get('file')
  file(@CurrentUser() user: AuthUser): Promise<DataExportLinkDto> {
    return this.exports.link(user.id);
  }
}
