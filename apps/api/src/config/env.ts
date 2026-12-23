import { z } from 'zod';

const bool = z.preprocess((v) => (v === 'true' || v === '1' ? true : v === 'false' || v === '0' || v === '' ? false : v), z.boolean());
const blankAsUnset = (v: unknown) => (v === '' ? undefined : v);
const optional = z.preprocess(blankAsUnset, z.string().optional());

const S3_SETTINGS = ['S3_ENDPOINT', 'S3_BUCKET', 'S3_PRIVATE_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'S3_PUBLIC_URL'] as const;
const DEV_KYC_HASH_SECRET = 'dev-only-kyc-hash-secret-change-me-000000';
const DEV_PAYOUT_ENCRYPTION_KEY = 'dev-only-payout-encryption-key-change-me-00';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  /** Proxies in front of the API that add to X-Forwarded-For; rate limits count per visitor address. */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(1),
  WEB_ORIGIN: z.url().default('http://localhost:3000'),
  API_PUBLIC_URL: z.url().default('http://localhost:4000'),

  DATABASE_URL: z.string().min(1),
  DATABASE_URL_TEST: optional,
  DATABASE_POOL_MAX: z.coerce.number().int().default(10),
  REDIS_URL: z.string().default('redis://localhost:6379'),

  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  ACCESS_TOKEN_TTL_SEC: z.coerce.number().int().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().default(30),
  COOKIE_SECURE: bool.default(false),
  COOKIE_DOMAIN: optional,

  STRIPE_SECRET_KEY: optional,
  STRIPE_PUBLISHABLE_KEY: optional,
  STRIPE_WEBHOOK_SECRET: optional,

  SMTP_URL: z.preprocess(blankAsUnset, z.string().default('smtp://localhost:1025')),
  MAIL_FROM: z.preprocess(blankAsUnset, z.string().default('Hongwang <no-reply@hongwang.local>')),

  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  S3_ENDPOINT: optional,
  S3_REGION: z.string().default('auto'),
  S3_BUCKET: optional,
  /** ID documents (M3): a bucket with no public access, read through presigned URLs only. */
  S3_PRIVATE_BUCKET: optional,
  S3_ACCESS_KEY_ID: optional,
  S3_SECRET_ACCESS_KEY: optional,
  S3_PUBLIC_URL: optional,

  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,

  AUTO_APPROVE_LISTINGS: bool.default(true),
  /** Keys the hash of ID document numbers (duplicate checks without storing the number). */
  KYC_HASH_SECRET: z.string().min(32).default(DEV_KYC_HASH_SECRET),
  /** Encrypts hosts' bank account numbers (common/crypto.ts). */
  PAYOUT_ENCRYPTION_KEY: z.string().min(32).default(DEV_PAYOUT_ENCRYPTION_KEY),
}).superRefine((env, ctx) => {
  if (env.NODE_ENV === 'production' && env.KYC_HASH_SECRET === DEV_KYC_HASH_SECRET) {
    ctx.addIssue({ code: 'custom', path: ['KYC_HASH_SECRET'], message: 'set a real secret in production' });
  }
  if (env.NODE_ENV === 'production' && env.PAYOUT_ENCRYPTION_KEY === DEV_PAYOUT_ENCRYPTION_KEY) {
    ctx.addIssue({ code: 'custom', path: ['PAYOUT_ENCRYPTION_KEY'], message: 'set a real key in production' });
  }
  // Development keeps uploads on local disk; staging and production use S3 (Cloudflare R2). A server's
  // disk is wiped on redeploy and isn't shared between instances, so production refuses `local`.
  if (env.NODE_ENV === 'production' && env.STORAGE_DRIVER !== 's3') {
    ctx.addIssue({ code: 'custom', path: ['STORAGE_DRIVER'], message: "must be 's3' in production (local disk uploads are lost on redeploy)" });
  }
  if (env.STORAGE_DRIVER === 's3') {
    for (const key of S3_SETTINGS) {
      if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'required when STORAGE_DRIVER=s3' });
    }
  }
});

export type Env = z.infer<typeof envSchema>;

/** Inject the parsed environment: `constructor(@Inject(ENV) private readonly env: Env) {}` */
export const ENV = Symbol('ENV');

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment:\n${issues}`);
  }
  return parsed.data;
}
