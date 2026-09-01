import { randomBytes } from 'node:crypto';

const crockford = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function createUlid(): string {
  const timestamp = Date.now();
  let time = timestamp;
  let encodedTime = '';
  for (let index = 0; index < 10; index += 1) {
    encodedTime = `${crockford[time % 32]!}${encodedTime}`;
    time = Math.floor(time / 32);
  }

  const bytes = randomBytes(16);
  let encodedRandom = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5 && encodedRandom.length < 16) {
      bits -= 5;
      encodedRandom += crockford[(buffer >> bits) & 31]!;
    }
  }
  while (encodedRandom.length < 16) encodedRandom += '0';
  return `${encodedTime}${encodedRandom}`;
}
