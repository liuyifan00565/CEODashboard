/*
 * 更新时间: 2026-07-24 10:00:00 CST
 * 更新内容: 新增超级管理员两步验证（TOTP）加密核心：base32 编解码、密钥/恢复码生成、
 *          HOTP/TOTP（HMAC-SHA1，RFC 4226/6238），以及带时间窗容差的验证。仅用 node:crypto，无第三方依赖。
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;
// 验证时前后各容忍一个时间步，覆盖手机与服务器的少量时钟漂移。
const DEFAULT_VERIFY_WINDOW = 1;
const SECRET_BYTES = 20; // 160 位，符合 RFC 4226 推荐的 HMAC-SHA1 密钥长度。

/** 将字节缓冲编码为无填充的大写 base32（RFC 4648）。 */
export function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

/** 解码 base32 字符串为字节缓冲；忽略空白、连字符与填充符，大小写不敏感。 */
export function base32Decode(input) {
  const clean = String(input || '').toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) {
      throw Object.assign(new Error('恢复码或密钥包含非法字符'), { code: 'INVALID_BASE32' });
    }
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** 生成一枚新的 TOTP 密钥，返回 base32 文本（供录入与二维码使用）。 */
export function generateTotpSecret() {
  return base32Encode(randomBytes(SECRET_BYTES));
}

// HOTP（RFC 4226）：给定密钥字节与计数器，产出定长数字口令。
function hotp(secretBuffer, counter, digits = TOTP_DIGITS) {
  const counterBuffer = Buffer.alloc(8);
  // 计数器为 64 位大端；用两个 32 位写入避免 BigInt 依赖。
  counterBuffer.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuffer.writeUInt32BE(counter >>> 0, 4);
  const digest = createHmac('sha1', secretBuffer).update(counterBuffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24)
    | ((digest[offset + 1] & 0xff) << 16)
    | ((digest[offset + 2] & 0xff) << 8)
    | (digest[offset + 3] & 0xff);
  return String(binary % 10 ** digits).padStart(digits, '0');
}

/** 计算某一时刻的 TOTP 口令（RFC 6238），主要供测试与内部复用。 */
export function generateTotp(secretBase32, { now = Date.now(), step = TOTP_STEP_SECONDS, digits = TOTP_DIGITS } = {}) {
  const counter = Math.floor(now / 1000 / step);
  return hotp(base32Decode(secretBase32), counter, digits);
}

// 定长字符串的恒定时间比较：先判长度，再用 timingSafeEqual。
function safeEqualString(a, b) {
  const bufferA = Buffer.from(String(a));
  const bufferB = Buffer.from(String(b));
  if (bufferA.length !== bufferB.length) return false;
  return timingSafeEqual(bufferA, bufferB);
}

/**
 * 找到与口令匹配的时间步计数器，允许前后各 window 个时间步的漂移；无匹配返回 null。
 * 返回计数器供防重放使用（登录侧记录已用步长，拒绝重复或更旧的口令）。
 */
export function matchTotpStep(secretBase32, token, { now = Date.now(), window = DEFAULT_VERIFY_WINDOW, step = TOTP_STEP_SECONDS, digits = TOTP_DIGITS } = {}) {
  const normalized = String(token || '').trim();
  if (!new RegExp(`^\\d{${digits}}$`).test(normalized)) return null;
  const secretBuffer = base32Decode(secretBase32);
  const counter = Math.floor(now / 1000 / step);
  for (let offset = -window; offset <= window; offset += 1) {
    const candidate = hotp(secretBuffer, counter + offset, digits);
    if (safeEqualString(candidate, normalized)) return counter + offset;
  }
  return null;
}

/**
 * 校验用户输入的 TOTP 口令，允许前后各 window 个时间步的漂移。
 * token 只接受纯数字；非法输入直接判否，不抛错。
 */
export function verifyTotp(secretBase32, token, options = {}) {
  return matchTotpStep(secretBase32, token, options) != null;
}

/** 构造 otpauth:// 迁移 URI，供验证器 App 扫码导入。 */
export function buildOtpauthUri({ secret, accountName, issuer }) {
  const label = encodeURIComponent(`${issuer}:${accountName}`);
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export const TOTP_CONSTANTS = Object.freeze({
  step: TOTP_STEP_SECONDS,
  digits: TOTP_DIGITS,
  window: DEFAULT_VERIFY_WINDOW,
});
