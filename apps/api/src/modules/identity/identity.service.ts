import {
  normalizeDocumentNumber,
  todayInBangkok,
  type IdentityStatusDto,
  type IdentityUploadInput,
  type SubmitIdentityInput,
  type UploadTarget,
} from '@hongwang/shared';
import { Inject, Injectable } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import { AbilityFactory, assertCan } from '../../authz/ability';
import type { AuthUser } from '../../common/auth';
import { badRequest, conflict, notFound } from '../../common/errors';
import { ENV, type Env } from '../../config/env';
import { InjectDb, type Database, type DbOrTx } from '../../database/database.module';
import { kycSubmissions, users } from '../../database/schema';
import { StorageService } from '../../infra/storage/storage.service';
import { hashDocumentNumber, identityKeyPrefix, toStatusDto } from './identity-core';

/** Owner: Identity module. The host's side of the ID check (onboarding step 2, design C1). */
@Injectable()
export class IdentityService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly abilities: AbilityFactory,
    private readonly storage: StorageService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async status(user: AuthUser, tx: DbOrTx = this.db): Promise<IdentityStatusDto> {
    const [u] = await tx.select({ kycStatus: users.kycStatus }).from(users).where(eq(users.id, user.id)).limit(1);
    if (!u) throw notFound('User');
    return toStatusDto(u.kycStatus, await this.latest(tx, user.id));
  }

  /** A private upload link for one photo. */
  async uploadTarget(user: AuthUser, input: IdentityUploadInput): Promise<UploadTarget> {
    assertCan(this.abilities.for(user), 'create', 'Identity', { userId: user.id });
    this.assertCanSubmit(await this.status(user));
    const key = this.storage.newKey(identityKeyPrefix(user.id, input.kind), input.contentType);
    return this.storage.createPrivateUploadTarget(key, input.contentType, input.size);
  }

  async submit(user: AuthUser, input: SubmitIdentityInput, now = new Date()): Promise<IdentityStatusDto> {
    assertCan(this.abilities.for(user), 'create', 'Identity', { userId: user.id });
    if (input.expiresOn <= todayInBangkok(now)) {
      throw badRequest('This document has expired. Use one that’s still valid.', [{ path: ['expiresOn'], message: 'Expired' }]);
    }
    const files = { frontKey: input.frontKey, backKey: input.documentType === 'national_id' ? input.backKey! : null, selfieKey: input.selfieKey };
    const kinds = { frontKey: 'front', backKey: 'back', selfieKey: 'selfie' } as const;
    for (const [field, key] of Object.entries(files) as [keyof typeof kinds, string | null][]) {
      if (key === null) continue;
      if (!key.startsWith(identityKeyPrefix(user.id, kinds[field])) || !(await this.storage.existsPrivate(key))) {
        throw badRequest('We couldn’t find that photo. Upload it again.', [{ path: [field], message: 'Not uploaded' }]);
      }
    }
    const number = normalizeDocumentNumber(input.documentNumber);
    return this.db.transaction(async (tx) => {
      // One submission at a time per person.
      await tx.select({ id: users.id }).from(users).where(eq(users.id, user.id)).for('update');
      this.assertCanSubmit(await this.status(user, tx));
      await tx.insert(kycSubmissions).values({
        userId: user.id,
        documentType: input.documentType,
        legalName: input.legalName,
        documentNumberHash: hashDocumentNumber(this.env.KYC_HASH_SECRET, input.documentType, number),
        documentLast4: number.slice(-4),
        expiresOn: input.expiresOn,
        ...files,
        createdAt: now,
      });
      await tx.update(users).set({ kycStatus: 'pending', updatedAt: now }).where(eq(users.id, user.id));
      return this.status(user, tx);
    });
  }

  private assertCanSubmit(s: IdentityStatusDto) {
    if (s.kycStatus === 'verified') throw conflict('Your identity is already verified.');
    if (s.latest?.status === 'pending') throw conflict('We’re still checking the photos you sent.');
    if (!s.canSubmit) throw conflict('Our trust team will contact you about your identity check.');
  }

  private async latest(tx: DbOrTx, userId: string) {
    const [row] = await tx.select().from(kycSubmissions).where(eq(kycSubmissions.userId, userId)).orderBy(desc(kycSubmissions.createdAt)).limit(1);
    return row;
  }
}
