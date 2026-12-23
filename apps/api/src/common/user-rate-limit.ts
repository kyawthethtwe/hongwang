import { ERROR_CODES } from '@hongwang/shared';
import {
  applyDecorators,
  Injectable,
  SetMetadata,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectThrottlerStorage, type ThrottlerStorage } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { AuthUser } from './auth';
import { AppException } from './errors';

export interface UserRateLimitOptions {
  /** Counter name, e.g. 'booking-create'. */
  name: string;
  limit: number;
  ttlMs: number;
  message: string;
}

const USER_RATE_LIMIT = 'hongwang:user-rate-limit';

/**
 * Per-account limit for one route. The global ThrottlerGuard runs before auth and can't see the
 * user; this route guard runs after it. Counts in the throttler's storage.
 */
@Injectable()
export class UserRateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectThrottlerStorage() private readonly storage: ThrottlerStorage,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const opts = this.reflector.get<UserRateLimitOptions | undefined>(USER_RATE_LIMIT, context.getHandler());
    const http = context.switchToHttp();
    const user = http.getRequest<Request & { user?: AuthUser }>().user;
    if (!opts || !user) return true;

    const { isBlocked, timeToBlockExpire } = await this.storage.increment(
      `${opts.name}:user:${user.id}`,
      opts.ttlMs,
      opts.limit,
      opts.ttlMs,
      opts.name,
    );
    if (!isBlocked) return true;
    http.getResponse<Response>().setHeader('Retry-After', String(Math.max(1, timeToBlockExpire)));
    throw new AppException(429, ERROR_CODES.rateLimited, opts.message);
  }
}

/** For routes that require a session. */
export const UserRateLimit = (opts: UserRateLimitOptions) =>
  applyDecorators(SetMetadata(USER_RATE_LIMIT, opts), UseGuards(UserRateLimitGuard));
