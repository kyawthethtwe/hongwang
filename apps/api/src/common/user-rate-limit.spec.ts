import { ERROR_CODES } from '@hongwang/shared';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ThrottlerStorageService } from '@nestjs/throttler';
import { UserRateLimit, UserRateLimitGuard } from './user-rate-limit';

class Routes {
  @UserRateLimit({ name: 'booking-create', limit: 2, ttlMs: 60_000, message: 'Slow down' })
  limited() {}

  open() {}
}

function context(handler: keyof Routes, userId: string | null) {
  const headers: Record<string, string> = {};
  const ctx = {
    getHandler: () => Routes.prototype[handler],
    switchToHttp: () => ({
      getRequest: () => ({ user: userId ? { id: userId, role: 'guest', sessionId: 's1' } : undefined }),
      getResponse: () => ({ setHeader: (k: string, v: string) => (headers[k] = v) }),
    }),
  } as unknown as ExecutionContext;
  return { ctx, headers };
}

describe('UserRateLimitGuard', () => {
  let storage: ThrottlerStorageService;
  let guard: UserRateLimitGuard;

  beforeEach(() => {
    storage = new ThrottlerStorageService();
    guard = new UserRateLimitGuard(new Reflector(), storage);
  });
  afterEach(() => storage.onApplicationShutdown());

  it('allows `limit` requests per user, then 429 RATE_LIMITED with Retry-After', async () => {
    await expect(guard.canActivate(context('limited', 'u1').ctx)).resolves.toBe(true);
    await expect(guard.canActivate(context('limited', 'u1').ctx)).resolves.toBe(true);
    const third = context('limited', 'u1');
    await expect(guard.canActivate(third.ctx)).rejects.toMatchObject({ status: 429, code: ERROR_CODES.rateLimited, message: 'Slow down' });
    expect(Number(third.headers['Retry-After'])).toBeGreaterThan(0);
  });

  it('counts each user separately', async () => {
    for (let i = 0; i < 2; i++) await guard.canActivate(context('limited', 'u1').ctx);
    await expect(guard.canActivate(context('limited', 'u2').ctx)).resolves.toBe(true);
  });

  it('ignores routes without the decorator and requests without a user', async () => {
    for (let i = 0; i < 5; i++) {
      await expect(guard.canActivate(context('open', 'u1').ctx)).resolves.toBe(true);
      await expect(guard.canActivate(context('limited', null).ctx)).resolves.toBe(true);
    }
  });
});
