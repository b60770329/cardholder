export const ITERATIONS = 600_000;
const MAX_ITERATIONS = 5_000_000;
export type Bytes = Uint8Array<ArrayBuffer>;
export interface Sealed { iv: Bytes; data: ArrayBuffer }

export const utf8 = (s: string): Bytes => new Uint8Array(new TextEncoder().encode(s));
export const random = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));

export async function deriveKey(secret: string, salt: Bytes, iterations: number, usages: KeyUsage[]): Promise<CryptoKey> {
  if (!Number.isInteger(iterations) || iterations < 100_000 || iterations > MAX_ITERATIONS) throw new Error('Неверные параметры ключа');
  const base = await crypto.subtle.importKey('raw', utf8(secret.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, usages);
}

/** context привязывает шифротекст к месту хранения: записи нельзя незаметно поменять местами. */
export async function seal(key: CryptoKey, data: BufferSource, context: Bytes): Promise<Sealed> {
  const iv = random(12);
  return { iv, data: await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: context }, key, data) };
}

export function open(key: CryptoKey, s: Sealed, context: Bytes): Promise<ArrayBuffer> {
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: s.iv, additionalData: context }, key, s.data);
}
