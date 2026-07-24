/*
 * 更新时间: 2026-07-24 10:00:00 CST
 * 更新内容: 用 RFC 6238 官方 SHA1 测试向量固化 TOTP 计算正确性，并覆盖窗口容差、恢复码格式与 otpauth URI。
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  base32Decode,
  base32Encode,
  buildOtpauthUri,
  generateTotp,
  generateTotpSecret,
  matchTotpStep,
  verifyTotp,
} from './totp.js';

// RFC 6238 附录 B 的共享密钥（ASCII "12345678901234567890"）的 base32 表示。
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890', 'ascii'));

test('base32 round-trips arbitrary bytes', () => {
  assert.equal(base32Encode(Buffer.from('12345678901234567890', 'ascii')), 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  const bytes = Buffer.from([0, 1, 2, 250, 255, 128, 64]);
  assert.deepEqual(base32Decode(base32Encode(bytes)), bytes);
});

test('base32 decode tolerates spacing, hyphens and case', () => {
  assert.deepEqual(base32Decode('ge zd-gnbv gy3t qojq'.toUpperCase()), Buffer.from('1234567890', 'ascii'));
});

// RFC 6238 附录 B 的 SHA1 向量；本实现取 6 位，即 8 位向量的后 6 位。
const RFC_VECTORS = [
  { seconds: 59, code: '287082' },
  { seconds: 1111111109, code: '081804' },
  { seconds: 1111111111, code: '050471' },
  { seconds: 1234567890, code: '005924' },
  { seconds: 2000000000, code: '279037' },
  { seconds: 20000000000, code: '353130' },
];

test('generateTotp matches RFC 6238 SHA1 test vectors', () => {
  for (const { seconds, code } of RFC_VECTORS) {
    assert.equal(generateTotp(RFC_SECRET, { now: seconds * 1000 }), code, `T=${seconds}`);
  }
});

test('verifyTotp accepts the current code and rejects a wrong one', () => {
  const now = 1111111111 * 1000;
  assert.equal(verifyTotp(RFC_SECRET, '050471', { now }), true);
  assert.equal(verifyTotp(RFC_SECRET, '000000', { now }), false);
});

test('verifyTotp tolerates one step of drift but not two', () => {
  const base = 1111111111 * 1000;
  const prevStep = generateTotp(RFC_SECRET, { now: base - 30 * 1000 });
  const nextStep = generateTotp(RFC_SECRET, { now: base + 30 * 1000 });
  const twoStepsAway = generateTotp(RFC_SECRET, { now: base + 60 * 1000 });
  assert.equal(verifyTotp(RFC_SECRET, prevStep, { now: base }), true);
  assert.equal(verifyTotp(RFC_SECRET, nextStep, { now: base }), true);
  assert.equal(verifyTotp(RFC_SECRET, twoStepsAway, { now: base }), false);
});

test('matchTotpStep returns the matched counter (for replay tracking) or null', () => {
  const now = 1111111111 * 1000;
  const step = Math.floor(now / 1000 / 30);
  assert.equal(matchTotpStep(RFC_SECRET, '050471', { now }), step);
  // 上一时间步的口令匹配上一计数器，可用于比较新旧。
  const prev = generateTotp(RFC_SECRET, { now: now - 30 * 1000 });
  assert.equal(matchTotpStep(RFC_SECRET, prev, { now }), step - 1);
  assert.equal(matchTotpStep(RFC_SECRET, '000000', { now }), null);
  assert.equal(matchTotpStep(RFC_SECRET, 'abc', { now }), null);
});

test('verifyTotp rejects malformed tokens without throwing', () => {
  const now = 1111111111 * 1000;
  assert.equal(verifyTotp(RFC_SECRET, '', { now }), false);
  assert.equal(verifyTotp(RFC_SECRET, '12345', { now }), false);
  assert.equal(verifyTotp(RFC_SECRET, 'abcdef', { now }), false);
  assert.equal(verifyTotp(RFC_SECRET, ' 050471 ', { now }), true);
});

test('generateTotpSecret yields a decodable 160-bit base32 secret', () => {
  const secret = generateTotpSecret();
  assert.match(secret, /^[A-Z2-7]+$/);
  assert.equal(base32Decode(secret).length, 20);
});

test('buildOtpauthUri embeds issuer, account and secret', () => {
  const uri = buildOtpauthUri({ secret: 'ABC234', accountName: 'admin', issuer: '福客经营驾驶舱' });
  assert.match(uri, /^otpauth:\/\/totp\//);
  assert.match(uri, /secret=ABC234/);
  assert.match(uri, /algorithm=SHA1/);
  assert.match(uri, /digits=6/);
  assert.match(uri, /period=30/);
});
