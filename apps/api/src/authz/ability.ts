import {
  AbilityBuilder,
  createMongoAbility,
  subject as caslSubject,
  type ForcedSubject,
  type MongoAbility,
} from '@casl/ability';
import { Global, Injectable, Module } from '@nestjs/common';
import type { AuthUser } from '../common/auth';
import { forbidden } from '../common/errors';

/**
 * Ownership, not roles (whiteboard "Key decisions"): one account type, CASL checks hostId and
 * guestId, and admin is the only global role. Rows follow the role matrix on the whiteboard.
 *
 * Usage in a service:
 *   const ability = this.abilities.for(user);
 *   assertCan(ability, 'update', 'Listing', listingRow);   // throws 403 FORBIDDEN
 *   if (ability.can('approve', sub('Booking', bookingRow))) ...
 */
export type Action =
  | 'manage'
  | 'read'
  | 'create'
  | 'update'
  | 'delete'
  | 'book'
  | 'approve'
  | 'offer'
  | 'accept_offer'
  | 'reject'
  | 'cancel'
  | 'pay'
  | 'review'
  | 'moderate';

export type SubjectName = 'Listing' | 'Booking' | 'User' | 'Payout' | 'Thread' | 'Review' | 'AuditLog' | 'Identity' | 'Queue' | 'Dispute' | 'Receipt';

/** Fields CASL conditions look at, per subject. Rows passed to `sub()` must include them. */
type SubjectFields = {
  Listing: { hostId: string; status: string };
  Booking: { guestId: string; hostId: string; status: string };
  User: { id: string; role: string };
  Payout: { hostId: string };
  Thread: { guestId: string; hostId: string };
  Review: { authorId: string };
  AuditLog: Record<string, never>;
  Identity: { userId: string };
  Dispute: { guestId: string; hostId: string };
  Receipt: { guestId: string };
  /** Bull Board (/api/admin/queues). */
  Queue: Record<string, never>;
};
type Tagged = { [K in SubjectName]: ForcedSubject<K> & SubjectFields[K] }[SubjectName];

export type AppAbility = MongoAbility<[Action, SubjectName | 'all' | Tagged]>;

/** Tag a plain row with its subject type for CASL: `ability.can('update', sub('Listing', row))`. */
export const sub = <K extends SubjectName>(type: K, row: SubjectFields[K]) =>
  caslSubject(type, { ...row }) as unknown as Tagged;

export function defineAbilityFor(user: AuthUser | undefined): AppAbility {
  const { can, cannot, build } = new AbilityBuilder<AppAbility>(createMongoAbility);

  // Everyone: search and view published listings.
  can('read', 'Listing', { status: 'published' });

  if (user) {
    // Listings: create, and manage your own.
    can('create', 'Listing');
    can(['read', 'update', 'delete'], 'Listing', { hostId: user.id });
    // Request or instant-book: any published listing that isn't yours.
    can('book', 'Listing', { status: 'published' });
    cannot('book', 'Listing', { hostId: user.id });

    // Bookings as guest: read, pay, cancel your own; review after the stay.
    can(['read', 'pay', 'cancel', 'review', 'accept_offer'], 'Booking', { guestId: user.id });
    // Bookings as host: read, approve, reject, cancel (full refund) on your listings.
    can(['read', 'approve', 'offer', 'reject', 'cancel', 'review'], 'Booking', { hostId: user.id });

    can(['read', 'update', 'delete'], 'User', { id: user.id });
    can(['read', 'update'], 'Payout', { hostId: user.id });
    can(['read', 'create'], 'Identity', { userId: user.id });
    // Disputes: the guest reports a problem; both sides can read it.
    can(['read', 'create'], 'Dispute', { guestId: user.id });
    can('read', 'Dispute', { hostId: user.id });

    // Payment receipts: the guest who paid.
    can('read', 'Receipt', { guestId: user.id });

    // Inbox threads: guest and host only.
    can(['read', 'update'], 'Thread', { guestId: user.id });
    can(['read', 'update'], 'Thread', { hostId: user.id });

    if (user.role === 'admin') {
      can('manage', 'all');
      // Not other people's threads (admins get those with disputes, M3/M4).
      cannot(['read', 'update'], 'Thread', { guestId: { $ne: user.id }, hostId: { $ne: user.id } });
      // Admins can't suspend each other from the console.
      cannot('moderate', 'User', { role: 'admin' });
      // Nobody approves their own ID, or verifies or pays themselves.
      cannot('moderate', 'Identity', { userId: user.id });
      cannot('moderate', 'Payout', { hostId: user.id });
      cannot('moderate', 'Dispute', { guestId: user.id });
      cannot('moderate', 'Dispute', { hostId: user.id });
    }
  }

  return build();
}

@Injectable()
export class AbilityFactory {
  for(user: AuthUser | undefined): AppAbility {
    return defineAbilityFor(user);
  }
}

/** Throws 403 unless `ability` allows `action` on `row` (or on the subject type when row is omitted). */
export function assertCan<K extends SubjectName>(
  ability: AppAbility,
  action: Action,
  type: K,
  row?: SubjectFields[K],
  message?: string,
) {
  const ok = row ? ability.can(action, sub(type, row)) : ability.can(action, type);
  if (!ok) throw forbidden(message);
}

@Global()
@Module({ providers: [AbilityFactory], exports: [AbilityFactory] })
export class AuthzModule {}
