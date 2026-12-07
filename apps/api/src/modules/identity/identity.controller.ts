import { identityUploadInputSchema, submitIdentityInputSchema, type IdentityStatusDto, type UploadTarget } from '@hongwang/shared';
import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { createZodDto } from 'nestjs-zod';
import { CurrentUser, type AuthUser } from '../../common/auth';
import { IdentityService } from './identity.service';

class IdentityUploadDto extends createZodDto(identityUploadInputSchema) {}
class SubmitIdentityDto extends createZodDto(submitIdentityInputSchema) {}

/** Owner: Identity module. Routes: packages/shared/src/schemas/identity.ts. */
@Controller('identity')
export class IdentityController {
  constructor(private readonly identity: IdentityService) {}

  @Get('me')
  me(@CurrentUser() user: AuthUser): Promise<IdentityStatusDto> {
    return this.identity.status(user);
  }

  @Post('upload-url')
  @HttpCode(200)
  uploadUrl(@CurrentUser() user: AuthUser, @Body() body: IdentityUploadDto): Promise<UploadTarget> {
    return this.identity.uploadTarget(user, body);
  }

  @Post()
  @HttpCode(200)
  submit(@CurrentUser() user: AuthUser, @Body() body: SubmitIdentityDto): Promise<IdentityStatusDto> {
    return this.identity.submit(user, body);
  }
}
