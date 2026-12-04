import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/**
 * 管理员密码摘要（node:crypto 的 scrypt，无需额外依赖）。
 * 存储格式：`scrypt$N$r$p$<salt-b64url>$<hash-b64url>`，参数随摘要一起保存，
 * 便于将来调高强度时兼容旧记录。
 */
const KEY_LENGTH = 64;
const SALT_BYTES = 16;
const COST = 16384; // N
const BLOCK_SIZE = 8; // r
const PARALLELISM = 1; // p
const MAX_MEM = 64 * 1024 * 1024;

function derive(password: string, salt: Buffer, keyLength: number, cost: number, blockSize: number, parallelism: number): Buffer {
  return scryptSync(password, salt, keyLength, {
    N: cost,
    r: blockSize,
    p: parallelism,
    maxmem: MAX_MEM,
  });
}

/** 生成密码摘要。 */
export function hashPassword(password: string): string {
  const salt = randomBytes(SALT_BYTES);
  const hash = derive(password, salt, KEY_LENGTH, COST, BLOCK_SIZE, PARALLELISM);
  return ['scrypt', COST, BLOCK_SIZE, PARALLELISM, salt.toString('base64url'), hash.toString('base64url')].join('$');
}

/** 校验密码；摘要缺失或格式异常一律返回 false，比较过程为恒定时间。 */
export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  if (!stored) return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const cost = Number(parts[1]);
  const blockSize = Number(parts[2]);
  const parallelism = Number(parts[3]);
  const saltText = parts[4];
  const hashText = parts[5];
  if (!Number.isInteger(cost) || !Number.isInteger(blockSize) || !Number.isInteger(parallelism)) return false;
  if (cost < 1024 || blockSize < 1 || parallelism < 1) return false;
  if (!saltText || !hashText) return false;

  let expected: Buffer;
  try {
    expected = Buffer.from(hashText, 'base64url');
  } catch {
    return false;
  }
  if (expected.length === 0) return false;

  let actual: Buffer;
  try {
    actual = derive(password, Buffer.from(saltText, 'base64url'), expected.length, cost, blockSize, parallelism);
  } catch {
    return false;
  }
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
