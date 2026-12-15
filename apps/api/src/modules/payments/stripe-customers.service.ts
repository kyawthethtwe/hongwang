import { Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { InjectDb, type Database } from '../../database/database.module';
import { users } from '../../database/schema';
import { StripeService } from './stripe.service';

/** Owner: Bookings & Payments module. One Stripe customer per guest, so a monthly stay's card can be saved for autopay. */
@Injectable()
export class StripeCustomers {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly stripe: StripeService,
  ) {}

  /** The guest's Stripe customer id, created on first use (idempotent per user). Null without Stripe. */
  async forUser(userId: string): Promise<string | null> {
    const stripe = this.stripe.client;
    if (!stripe) return null;
    const [u] = await this.db.select({ id: users.stripeCustomerId }).from(users).where(eq(users.id, userId)).limit(1);
    if (u?.id) return u.id;
    const customer = await stripe.customers.create({ metadata: { userId } }, { idempotencyKey: `customer-${userId}` });
    await this.db.update(users).set({ stripeCustomerId: customer.id }).where(and(eq(users.id, userId), isNull(users.stripeCustomerId)));
    const [after] = await this.db.select({ id: users.stripeCustomerId }).from(users).where(eq(users.id, userId)).limit(1);
    return after?.id ?? customer.id;
  }
}
