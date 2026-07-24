/*
 * 更新时间: 2026-07-24 20:00:00 CST
 * 更新内容: 覆盖两步验证密钥静态加密：往返、密文格式、篡改检测、历史明文兼容。
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { decryptSecret, encryptSecret, isEncryptedSecret } from './secretVault.js';

test('encryptSecret round-trips and produces a versioned, non-plaintext blob', () => {
  const plain = 'JBSWY3DPEHPK3PXP';
  const enc = encryptSecret(plain);
  assert.match(enc, /^v1:/);
  assert.notEqual(enc, plain);
  assert.equal(isEncryptedSecret(enc), true);
  assert.equal(decryptSecret(enc), plain);
});

test('two encryptions of the same secret differ (random IV) yet both decrypt', () => {
  const plain = 'ABCDEFGH23456777';
  const a = encryptSecret(plain);
  const b = encryptSecret(plain);
  assert.notEqual(a, b);
  assert.equal(decryptSecret(a), plain);
  assert.equal(decryptSecret(b), plain);
});

test('decryptSecret tolerates legacy plaintext (no version prefix)', () => {
  assert.equal(isEncryptedSecret('JBSWY3DPEHPK3PXP'), false);
  assert.equal(decryptSecret('JBSWY3DPEHPK3PXP'), 'JBSWY3DPEHPK3PXP');
});

test('a tampered ciphertext fails authentication rather than returning wrong data', () => {
  const enc = encryptSecret('SECRETSECRETSECR');
  const parts = enc.split(':');
  const body = Buffer.from(parts[3], 'base64');
  body[0] ^= 0xff;
  const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:${body.toString('base64')}`;
  assert.throws(() => decryptSecret(tampered));
});
