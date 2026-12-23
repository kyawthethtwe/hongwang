import { seedTarget } from './seed-target';

const LOCAL = 'postgres://hongwang@localhost:5433/hongwang';
const HOSTED = 'postgresql://postgres.ref@aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=no-verify';
const adminPassword = 'x'.repeat(12);

describe('seedTarget', () => {
  it('replaces a database on this computer, with one password for every account', () => {
    expect(seedTarget([], { DATABASE_URL: LOCAL })).toEqual({ url: LOCAL, ifEmpty: false, adminPassword: null });
    expect(seedTarget([`${LOCAL}_copy`], { DATABASE_URL: LOCAL }).url).toBe(`${LOCAL}_copy`);
  });

  it('never replaces a hosted database', () => {
    expect(() => seedTarget([HOSTED], { SEED_ADMIN_PASSWORD: adminPassword })).toThrow(/Refusing to replace/);
    expect(() => seedTarget([], { DATABASE_URL: LOCAL, NODE_ENV: 'production' })).toThrow(/Refusing to replace/);
  });

  it('fills an empty hosted database only with a separate admin password', () => {
    expect(() => seedTarget(['--if-empty'], { DATABASE_URL: HOSTED })).toThrow(/SEED_ADMIN_PASSWORD/);
    expect(() => seedTarget(['--if-empty'], { DATABASE_URL: HOSTED, SEED_ADMIN_PASSWORD: 'short' })).toThrow(/SEED_ADMIN_PASSWORD/);
    expect(seedTarget(['--if-empty'], { DATABASE_URL: HOSTED, SEED_ADMIN_PASSWORD: adminPassword })).toEqual({ url: HOSTED, ifEmpty: true, adminPassword });
  });
});
