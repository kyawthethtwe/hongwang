import { MAX_PHOTO_BYTES } from '@hongwang/shared';
import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Global,
  Headers,
  Get,
  HttpCode,
  Module,
  NotFoundException,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../../common/auth';
import { StorageService } from './storage.service';

/** Receives browser uploads when STORAGE_DRIVER=local (the URL comes from StorageService). */
@Controller('uploads')
export class UploadsController {
  constructor(private readonly storage: StorageService) {}

  @Public()
  @Put('local')
  @HttpCode(204)
  async putLocal(
    @Query('key') key: string,
    @Query('ct') contentType: string,
    @Query('exp') exp: string,
    @Query('sig') sig: string,
    @Headers('content-type') headerType: string | undefined,
    @Req() req: Request,
    @Query('scope') scope?: string,
  ) {
    const isPrivate = scope === 'private';
    if (!key || !this.storage.verifyLocalUpload(key, contentType, Number(exp), sig ?? '', isPrivate)) {
      throw new ForbiddenException('Upload link is invalid or expired');
    }
    if (headerType && headerType !== contentType) throw new BadRequestException('Content-Type mismatch');
    const body = await readBody(req, MAX_PHOTO_BYTES);
    await this.storage.writeLocal(key, body, isPrivate);
  }

  /** A private file (ID document, data export) in development, behind a signed 5-minute link. */
  @Public()
  @Get('private')
  async getPrivate(@Query('key') key: string, @Query('exp') exp: string, @Query('sig') sig: string, @Res() res: Response, @Query('as') downloadAs?: string) {
    if (!key || !this.storage.verifyLocalRead(key, Number(exp), sig ?? '', downloadAs)) throw new ForbiddenException('Link is invalid or expired');
    const body = await this.storage.readLocalPrivate(key).catch(() => null);
    if (!body) throw new NotFoundException('File not found');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    if (downloadAs) res.attachment(downloadAs);
    res.type(/\.(png|webp|pdf|zip)$/.exec(key)?.[1] ?? 'jpeg').send(body);
  }
}

function readBody(req: Request, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        reject(new BadRequestException('File too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

@Global()
@Module({
  controllers: [UploadsController],
  providers: [StorageService],
  exports: [StorageService],
})
export class StorageModule {}
