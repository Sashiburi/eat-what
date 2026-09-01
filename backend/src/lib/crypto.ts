import { createHmac, createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const inviteAlphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function hmacSha256(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value).digest('hex');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function createSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function createInviteCode(): string {
  const bytes = randomBytes(6);
  return Array.from(bytes, (byte) => inviteAlphabet[byte % inviteAlphabet.length]!).join('');
}

export function secretsEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, 'utf8');
  const rightBuffer = Buffer.from(right, 'utf8');
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}
