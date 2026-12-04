import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  TZ: z.string().default('Asia/Shanghai'),
  PUBLIC_BASE_URL: z.string().url(),
  DATABASE_PATH: z.string().min(1),
  UPLOAD_DIR: z.string().min(1),
  BACKUP_DIR: z.string().min(1),
  SETUP_TOKEN: z.string().min(24),
  SESSION_SECRET: z.string().min(32),
  INVITE_HMAC_SECRET: z.string().min(32),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  ALLOW_INSECURE_HTTP: z.enum(['0', '1']).default('0')
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(raw: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new Error(`Invalid environment: ${details}`);
  }

  if (parsed.data.SESSION_SECRET === parsed.data.INVITE_HMAC_SECRET) {
    throw new Error('SESSION_SECRET and INVITE_HMAC_SECRET must be different');
  }

  if (parsed.data.NODE_ENV === 'production'
    && parsed.data.PUBLIC_BASE_URL.startsWith('http://')
    && parsed.data.ALLOW_INSECURE_HTTP === '0') {
    throw new Error('PUBLIC_BASE_URL must use HTTPS in production (set ALLOW_INSECURE_HTTP=1 only for IP+HTTP private deployments)');
  }

  return parsed.data;
}
