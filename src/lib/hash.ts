/** 32-bit FNV-1a hash, returned as 8 lowercase hex chars. */
export function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

const FNV64_OFFSET = 0xcbf29ce484222325n;
const FNV64_PRIME = 0x100000001b3n;
const MASK64 = 0xffffffffffffffffn;
const utf8 = new TextEncoder();

/**
 * 64-bit FNV-1a over the string's UTF-8 bytes, returned as 16 lowercase hex chars. Used for bank
 * import hashes, where 32 bits would let two different rows collide too easily.
 */
export function fnv1a64(s: string): string {
  let h = FNV64_OFFSET;
  for (const byte of utf8.encode(s)) {
    h ^= BigInt(byte);
    h = (h * FNV64_PRIME) & MASK64;
  }
  return h.toString(16).padStart(16, "0");
}
