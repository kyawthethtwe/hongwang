/** Identity checks against real Postgres (M3; needs DATABASE_URL_TEST); storage and emails are fakes. */
import type { SubmitIdentityInput } from '@hongwang/shared';
import { eq } from 'drizzle-orm';
import type { Pool } from 'pg';
import { AbilityFactory } from '../src/authz/ability';
import type { AuthUser } from '../src/common/auth';
import { envSchema } from '../src/config/env';
import { createDatabase, type Database } from '../src/database/database.module';
import { adminAuditLog, kycSubmissions, users } from '../src/database/schema';
import type { StorageService } from '../src/infra/storage/storage.service';
import { AdminIdentityService } from '../src/modules/admin/admin-identity.service';
import { IdentityProcessor } from '../src/modules/identity/identity.processor';
import { IdentityService } from '../src/modules/identity/identity.service';
import type { NotificationsService } from '../src/modules/notifications/notifications.service';
import { SKIP_ENV, testDatabaseUrl, truncateAll } from './setup/database';
import { createUser } from './setup/fixtures';

const skipReason = process.env[SKIP_ENV];
const describeDb = skipReason ? describe.skip : describe;

describeDb('Identity checks (real Postgres)', () => {
  let db: Database;
  let pool: Pool;
  let identity: IdentityService;
  let review: AdminIdentityService;
  let retention: IdentityProcessor;
  const uploaded = new Set<string>();
  let keyCount = 0;
  const storage = {
    newKey: (prefix: string) => `${prefix.replace(/\/+$/, '')}/${++keyCount}.png`,
    createPrivateUploadTarget: jest.fn(async (key: string) => ({ uploadUrl: `https://upload.test/${key}`, method: 'PUT', headers: {}, key, publicUrl: '' })),
    existsPrivate: jest.fn(async (key: string) => uploaded.has(key)),
    privateReadUrl: jest.fn(async (key: string) => `https://read.test/${key}?sig=x`),
    deletePrivate: jest.fn(async (key: string) => void uploaded.delete(key)),
  };
  const notifications = { sendEmail: jest.fn(async () => undefined) };
  let admin: AuthUser;
  let host: AuthUser;

  beforeAll(() => {
    ({ db, pool } = createDatabase(testDatabaseUrl()!, 5));
    const env = envSchema.parse({
      NODE_ENV: 'test',
      DATABASE_URL: testDatabaseUrl(),
      WEB_ORIGIN: 'http://localhost:3000',
      JWT_ACCESS_SECRET: 'e2e-access-secret-0123456789abcdef0123',
      JWT_REFRESH_SECRET: 'e2e-refresh-secret-0123456789abcdef012',
    });
    const abilities = new AbilityFactory();
    const fakeStorage = storage as unknown as StorageService;
    identity = new IdentityService(db, abilities, fakeStorage, env);
    review = new AdminIdentityService(db, abilities, fakeStorage, notifications as unknown as NotificationsService, env);
    retention = new IdentityProcessor(db, fakeStorage);
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    await truncateAll(db);
    jest.clearAllMocks();
    uploaded.clear();
    admin = { ...(await createUser(db, 'admin')), role: 'admin' };
    await db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.id));
    host = await createUser(db, 'host');
  });

  /** Uploads the photos a document needs (through the API's upload links) and returns the submission. */
  async function photos(user: AuthUser, over: Partial<SubmitIdentityInput> = {}): Promise<SubmitIdentityInput> {
    const key = async (kind: 'front' | 'back' | 'selfie') => {
      const t = await identity.uploadTarget(user, { kind, contentType: 'image/png', size: 1000 });
      uploaded.add(t.key);
      return t.key;
    };
    return {
      documentType: 'national_id',
      legalName: 'Host No1',
      documentNumber: '1-1037-02071-81-1',
      expiresOn: '2031-03-01',
      frontKey: await key('front'),
      backKey: await key('back'),
      selfieKey: await key('selfie'),
      ...over,
    };
  }

  const kyc = async (id: string) => (await db.select({ k: users.kycStatus }).from(users).where(eq(users.id, id)))[0]!.k;
  const auditActions = async () => (await db.select({ a: adminAuditLog.action }).from(adminAuditLog)).map((r) => r.a);

  it('takes a submission once, only with the host’s own uploaded photos', async () => {
    const input = await photos(host);
    expect(input.frontKey).toMatch(new RegExp(`^kyc/${host.id}/front/`));

    const other = await createUser(db, 'other');
    await expect(identity.submit(other, input)).rejects.toMatchObject({ status: 400 });
    await expect(identity.submit(host, { ...input, frontKey: `kyc/${host.id}/front/never-uploaded.png` })).rejects.toMatchObject({ status: 400 });
    await expect(identity.submit(host, { ...input, expiresOn: '2020-01-01' })).rejects.toMatchObject({ status: 400 });

    const status = await identity.submit(host, input);
    expect(status).toMatchObject({ kycStatus: 'pending', canSubmit: false, latest: { status: 'pending', documentType: 'national_id' } });
    const [row] = await db.select().from(kycSubmissions);
    expect(row).toMatchObject({ documentLast4: '1811', legalName: 'Host No1' });
    expect(row!.documentNumberHash).not.toContain('1103702071811');
    await expect(identity.submit(host, input)).rejects.toMatchObject({ status: 409 });
    await expect(identity.uploadTarget(host, { kind: 'front', contentType: 'image/png', size: 1 })).rejects.toMatchObject({ status: 409 });
  });

  it('approves: admins only, never their own, then verified with an email and an audit row', async () => {
    const { latest } = await identity.submit(host, await photos(host));
    await expect(review.queue(host)).rejects.toMatchObject({ status: 403 });

    const [queued] = await review.queue(admin);
    expect(queued).toMatchObject({ id: latest!.id, status: 'pending', resubmitted: false, user: { name: 'Host N.' } });
    const detail = await review.detail(admin, latest!.id);
    expect(detail.files.map((f) => f.label)).toEqual(['Front of card', 'Back of card', 'Selfie holding card']);
    expect(detail.files[0]!.url).toMatch(/^https:\/\/read\.test\/kyc\//);
    expect(detail.checks.slice(0, 3)).toEqual([
      { tone: 'ok', label: 'Name on ID matches the account' },
      { tone: 'ok', label: 'Not expired (valid until Mar 2031)' },
      { tone: 'ok', label: 'Not used on another account' },
    ]);

    const mine = await identity.submit(admin, await photos(admin));
    await expect(review.approve(admin, mine.latest!.id)).rejects.toMatchObject({ status: 403 });

    const approved = await review.approve(admin, latest!.id);
    expect(approved).toMatchObject({ status: 'approved', kycStatus: 'verified', reviewedBy: { id: admin.id } });
    expect(await kyc(host.id)).toBe('verified');
    expect(notifications.sendEmail).toHaveBeenCalledWith(expect.objectContaining({ template: 'identity-approved', userId: host.id }));
    expect(await auditActions()).toEqual(['identity.approve']);
    await expect(review.approve(admin, latest!.id)).rejects.toMatchObject({ status: 409 });
    expect((await review.queue(admin)).map((k) => k.status)).toEqual(['pending', 'approved']);
  });

  it('rejects with a reason: the host retakes, and the resubmission shows what was wrong', async () => {
    const first = await identity.submit(host, await photos(host));
    await review.reject(admin, first.latest!.id, { reason: 'blurry', message: 'The back is out of focus.' });
    expect(await kyc(host.id)).toBe('rejected');
    expect(notifications.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ template: 'identity-rejected', data: expect.objectContaining({ reason: 'A photo was blurry or cropped.', message: 'The back is out of focus.', canRetry: true }) }),
    );
    expect(await identity.status(host)).toMatchObject({ canSubmit: true, latest: { status: 'rejected', message: 'The back is out of focus.' } });
    const [entry] = await db.select().from(adminAuditLog);
    expect(entry).toMatchObject({ action: 'identity.reject', targetType: 'user', targetId: host.id, note: 'Photo is blurry or cropped: The back is out of focus.' });

    const second = await identity.submit(host, await photos(host));
    expect((await review.queue(admin))[0]).toMatchObject({ id: second.latest!.id, resubmitted: true });
    expect(await review.detail(admin, second.latest!.id)).toMatchObject({ previous: { reason: 'blurry', message: 'The back is out of focus.' } });
  });

  it('after a fraud rejection the host can’t retry and never sees the note', async () => {
    const { latest } = await identity.submit(host, await photos(host));
    await review.reject(admin, latest!.id, { reason: 'fraud', message: 'Same face as a suspended account' });
    expect(notifications.sendEmail).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ message: null, canRetry: false }) }));
    expect(await identity.status(host)).toMatchObject({ canSubmit: false, latest: { message: null } });
    await expect(identity.uploadTarget(host, { kind: 'front', contentType: 'image/png', size: 1 })).rejects.toMatchObject({ status: 409 });
  });

  it('flags a document number already used on a suspended account', async () => {
    const jay = await createUser(db, 'jay');
    await identity.submit(jay, await photos(jay, { legalName: 'Jay No1' }));
    await db.update(users).set({ suspendedAt: new Date(), suspendedReason: 'chargebacks' }).where(eq(users.id, jay.id));

    const { latest } = await identity.submit(host, await photos(host));
    const { checks } = await review.detail(admin, latest!.id);
    expect(checks[2]).toEqual({ tone: 'bad', label: 'Same ID number was used on a suspended account (Jay N.)' });
  });

  it('deletes the files 90 days after the decision, and at once for deleted accounts', async () => {
    const now = new Date('2026-12-06T03:00:00Z');
    const day = 86_400_000;
    const decided = async (user: AuthUser, daysAgo: number) => {
      const { latest } = await identity.submit(user, await photos(user));
      await review.reject(admin, latest!.id, { reason: 'blurry' }, new Date(now.getTime() - daysAgo * day));
      return latest!.id;
    };
    const old = await decided(host, 91);
    const recent = await decided(await createUser(db, 'recent'), 89);
    const waiting = await createUser(db, 'waiting');
    await identity.submit(waiting, await photos(waiting));
    const gone = await createUser(db, 'gone');
    await identity.submit(gone, await photos(gone));
    await db.update(users).set({ deletedAt: now }).where(eq(users.id, gone.id));

    expect(await retention.deleteExpiredFiles(now)).toBe(2);
    const rows = await db.select({ id: kycSubmissions.id, userId: kycSubmissions.userId, deleted: kycSubmissions.filesDeletedAt }).from(kycSubmissions);
    const deleted = rows.filter((r) => r.deleted).map((r) => (r.id === old ? 'old' : r.userId === gone.id ? 'gone' : r.id === recent ? 'recent' : 'other'));
    expect(deleted.sort()).toEqual(['gone', 'old']);
    expect(storage.deletePrivate).toHaveBeenCalledTimes(6);
    expect((await review.detail(admin, old)).files).toEqual([]);
    expect(await retention.deleteExpiredFiles(now)).toBe(0);
  });
});
