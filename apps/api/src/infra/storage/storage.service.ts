import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { UploadTarget } from '@hongwang/shared';
import { Inject, Injectable } from '@nestjs/common';
import { ENV, type Env } from '../../config/env';

export const LOCAL_UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
/** Private files (ID documents) in development: never served statically. */
export const LOCAL_PRIVATE_DIR = path.resolve(process.cwd(), 'uploads-private');
const PRIVATE_READ_TTL_SEC = 5 * 60;
const UPLOAD_TTL_SEC = 10 * 60;

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
};

/**
 * Object storage (whiteboard: "R2 or Cloudinary", photos via presigned upload).
 * The browser PUTs the file straight to `uploadUrl`, then tells the API the `key`.
 * - STORAGE_DRIVER=s3 (staging, production): S3-compatible presigned PUT (Cloudflare R2, or AWS S3).
 * - STORAGE_DRIVER=local (development): HMAC-signed PUT to this API (UploadsController), served from /uploads.
 * `loadEnv` refuses `local` in production and requires every S3_* setting with `s3`.
 */
@Injectable()
export class StorageService {
  private readonly s3: S3Client | null;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.s3 =
      env.STORAGE_DRIVER === 's3'
        ? new S3Client({
            region: env.S3_REGION,
            endpoint: env.S3_ENDPOINT,
            forcePathStyle: true,
            // The SDK's default adds a checksum of an empty body to presigned uploads, which then fail.
            requestChecksumCalculation: 'WHEN_REQUIRED',
            responseChecksumValidation: 'WHEN_REQUIRED',
            credentials: { accessKeyId: env.S3_ACCESS_KEY_ID ?? '', secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? '' },
          })
        : null;
  }

  /** Builds a key like `listings/<listingId>/<uuid>.jpg`. */
  newKey(prefix: string, contentType: string): string {
    return `${prefix.replace(/\/+$/, '')}/${randomUUID()}.${EXT[contentType] ?? 'bin'}`;
  }

  publicUrl(key: string): string {
    if (this.env.STORAGE_DRIVER === 's3') return `${this.env.S3_PUBLIC_URL?.replace(/\/$/, '')}/${key}`;
    return `${this.env.API_PUBLIC_URL}/uploads/${key}`;
  }

  async createUploadTarget(key: string, contentType: string, size: number): Promise<UploadTarget> {
    if (this.s3) {
      const cmd = new PutObjectCommand({
        Bucket: this.env.S3_BUCKET,
        Key: key,
        ContentType: contentType,
        ContentLength: size,
      });
      const uploadUrl = await getSignedUrl(this.s3, cmd, { expiresIn: UPLOAD_TTL_SEC });
      return { uploadUrl, method: 'PUT', headers: { 'Content-Type': contentType }, key, publicUrl: this.publicUrl(key) };
    }
    const exp = Math.floor(Date.now() / 1000) + UPLOAD_TTL_SEC;
    const sig = this.sign(key, contentType, exp);
    const qs = new URLSearchParams({ key, ct: contentType, exp: String(exp), sig });
    return {
      uploadUrl: `${this.env.API_PUBLIC_URL}/api/uploads/local?${qs.toString()}`,
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      key,
      publicUrl: this.publicUrl(key),
    };
  }

  /** True once the object exists (call before attaching a key to a record). */
  async exists(key: string): Promise<boolean> {
    if (this.s3) {
      try {
        await this.s3.send(new HeadObjectCommand({ Bucket: this.env.S3_BUCKET, Key: key }));
        return true;
      } catch {
        return false;
      }
    }
    const { access } = await import('node:fs/promises');
    return access(this.localPath(key)).then(
      () => true,
      () => false,
    );
  }

  /** Server-side write (the seed's photos). */
  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    if (this.s3) {
      await this.s3.send(new PutObjectCommand({ Bucket: this.env.S3_BUCKET, Key: key, Body: body, ContentType: contentType }));
      return;
    }
    await this.writeLocal(key, body);
  }

  async delete(key: string): Promise<void> {
    if (this.s3) {
      await this.s3.send(new DeleteObjectCommand({ Bucket: this.env.S3_BUCKET, Key: key }));
      return;
    }
    await unlink(this.localPath(key)).catch(() => undefined);
  }

  // ---- private files (ID documents): a separate bucket or folder, read through short-lived links ----

  async createPrivateUploadTarget(key: string, contentType: string, size: number): Promise<UploadTarget> {
    if (this.s3) {
      const cmd = new PutObjectCommand({ Bucket: this.env.S3_PRIVATE_BUCKET, Key: key, ContentType: contentType, ContentLength: size });
      const uploadUrl = await getSignedUrl(this.s3, cmd, { expiresIn: UPLOAD_TTL_SEC });
      return { uploadUrl, method: 'PUT', headers: { 'Content-Type': contentType }, key, publicUrl: '' };
    }
    const exp = Math.floor(Date.now() / 1000) + UPLOAD_TTL_SEC;
    const qs = new URLSearchParams({ key, ct: contentType, exp: String(exp), sig: this.sign(`private:${key}`, contentType, exp), scope: 'private' });
    return { uploadUrl: `${this.env.API_PUBLIC_URL}/api/uploads/local?${qs.toString()}`, method: 'PUT', headers: { 'Content-Type': contentType }, key, publicUrl: '' };
  }

  /** A link that works for 5 minutes. With `downloadAs` the browser saves the file under that name. */
  async privateReadUrl(key: string, downloadAs?: string): Promise<string> {
    if (this.s3) {
      const cmd = new GetObjectCommand({
        Bucket: this.env.S3_PRIVATE_BUCKET,
        Key: key,
        ...(downloadAs ? { ResponseContentDisposition: `attachment; filename="${downloadAs}"` } : {}),
      });
      return getSignedUrl(this.s3, cmd, { expiresIn: PRIVATE_READ_TTL_SEC });
    }
    const exp = Math.floor(Date.now() / 1000) + PRIVATE_READ_TTL_SEC;
    const qs = new URLSearchParams({ key, exp: String(exp), sig: this.sign(`read:${key}`, downloadAs ?? '', exp), ...(downloadAs ? { as: downloadAs } : {}) });
    return `${this.env.API_PUBLIC_URL}/api/uploads/private?${qs.toString()}`;
  }

  async existsPrivate(key: string): Promise<boolean> {
    if (this.s3) {
      try {
        await this.s3.send(new HeadObjectCommand({ Bucket: this.env.S3_PRIVATE_BUCKET, Key: key }));
        return true;
      } catch {
        return false;
      }
    }
    const { access } = await import('node:fs/promises');
    return access(this.localPath(key, LOCAL_PRIVATE_DIR)).then(
      () => true,
      () => false,
    );
  }

  async putPrivate(key: string, body: Buffer, contentType: string): Promise<void> {
    if (this.s3) {
      await this.s3.send(new PutObjectCommand({ Bucket: this.env.S3_PRIVATE_BUCKET, Key: key, Body: body, ContentType: contentType }));
      return;
    }
    await this.writeLocal(key, body, true);
  }

  async deletePrivate(key: string): Promise<void> {
    if (this.s3) {
      await this.s3.send(new DeleteObjectCommand({ Bucket: this.env.S3_PRIVATE_BUCKET, Key: key }));
      return;
    }
    await unlink(this.localPath(key, LOCAL_PRIVATE_DIR)).catch(() => undefined);
  }

  // ---- local driver ----

  verifyLocalRead(key: string, exp: number, sig: string, downloadAs = ''): boolean {
    return this.verifySig(`read:${key}`, downloadAs, exp, sig);
  }

  /** Reads a private file in development (the link was checked first). */
  async readLocalPrivate(key: string): Promise<Buffer> {
    const { readFile } = await import('node:fs/promises');
    return readFile(this.localPath(key, LOCAL_PRIVATE_DIR));
  }

  verifyLocalUpload(key: string, contentType: string, exp: number, sig: string, isPrivate = false): boolean {
    return this.verifySig(isPrivate ? `private:${key}` : key, contentType, exp, sig);
  }

  async writeLocal(key: string, body: Buffer, isPrivate = false): Promise<void> {
    const file = this.localPath(key, isPrivate ? LOCAL_PRIVATE_DIR : LOCAL_UPLOAD_DIR);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, body);
  }

  private verifySig(signed: string, contentType: string, exp: number, sig: string): boolean {
    if (!Number.isFinite(exp) || exp < Date.now() / 1000) return false;
    const expected = Buffer.from(this.sign(signed, contentType, exp));
    const given = Buffer.from(sig);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  private localPath(key: string, dir = LOCAL_UPLOAD_DIR): string {
    const file = path.resolve(dir, key);
    if (!file.startsWith(dir + path.sep)) throw new Error('Invalid storage key');
    return file;
  }

  private sign(key: string, contentType: string, exp: number): string {
    return createHmac('sha256', this.env.JWT_ACCESS_SECRET).update(`${key}\n${contentType}\n${exp}`).digest('hex');
  }
}
