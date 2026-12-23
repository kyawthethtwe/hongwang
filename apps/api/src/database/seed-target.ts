const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const MIN_ADMIN_PASSWORD = 12;

export interface SeedTarget {
  url: string;
  /** Only fill a database that has no accounts yet. */
  ifEmpty: boolean;
  /** Null on this computer: every seeded account shares SEED_PASSWORD. */
  adminPassword: string | null;
}

/** Which database to seed. The seed empties every table first, so a hosted database needs `--if-empty`. */
export function seedTarget(args: string[], env: Record<string, string | undefined>): SeedTarget {
  const ifEmpty = args.includes('--if-empty');
  const url = args.find((a) => !a.startsWith('--')) ?? env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const hosted = env.NODE_ENV === 'production' || !LOCAL_HOSTS.has(new URL(url).hostname);
  if (!hosted) return { url, ifEmpty, adminPassword: null };

  if (!ifEmpty) throw new Error('Refusing to replace the data of a hosted database. Use pnpm db:seed:if-empty.');
  const adminPassword = env.SEED_ADMIN_PASSWORD ?? '';
  if (adminPassword.length < MIN_ADMIN_PASSWORD) {
    throw new Error(`Set SEED_ADMIN_PASSWORD (at least ${MIN_ADMIN_PASSWORD} characters): the shared demo password is public.`);
  }
  return { url, ifEmpty, adminPassword };
}
