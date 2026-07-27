/*
 * 更新时间: 2026-07-24 20:00:00 CST
 * 更新内容: 静态加密工具：用 AES-256-GCM 加密两步验证密钥落库，密钥来自 AUTH_SECRET_KEY 环境变量。
 *          解密兼容历史明文（无版本前缀者原样返回），便于既有设备平滑迁移；生产未配置密钥即报错。
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const VERSION = 'v1';

// 解析 32 字节密钥：优先 AUTH_SECRET_KEY（64 位 hex 或 base64，或任意串经 sha256 归一）；
// 生产必须显式配置；非生产回退到固定派生的开发密钥（非真实机密，仅保证本地/测试可用）。
function resolveKey() {
  const raw = String(process.env.AUTH_SECRET_KEY || '').trim();
  if (raw) {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, 'hex');
    const asBase64 = Buffer.from(raw, 'base64');
    if (asBase64.length === 32) return asBase64;
    return createHash('sha256').update(raw).digest();
  }
  if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
    throw Object.assign(
      new Error('AUTH_SECRET_KEY 未配置：生产环境必须提供用于加密两步验证密钥的密钥'),
      { code: 'MISSING_AUTH_SECRET_KEY' },
    );
  }
  return createHash('sha256').update('ceodashboard-dev-insecure-key').digest();
}

/** 判断落库值是否为本模块加密格式。 */
export function isEncryptedSecret(value) {
  return typeof value === 'string' && value.startsWith(`${VERSION}:`);
}

/** 加密明文密钥，返回 `v1:iv:tag:ciphertext`（各段 base64）。 */
export function encryptSecret(plaintext) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', resolveKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${VERSION}:${iv.toString('base64')}:${tag.toString('base64')}:${ciphertext.toString('base64')}`;
}

/** 解密；历史明文（无 `v1:` 前缀）原样返回，兼容迁移期。 */
export function decryptSecret(stored) {
  if (!isEncryptedSecret(stored)) return String(stored ?? '');
  const [, ivB64, tagB64, ctB64] = String(stored).split(':');
  const decipher = createDecipheriv('aes-256-gcm', resolveKey(), Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()]).toString('utf8');
}
