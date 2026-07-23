// 更新时间: 2026-07-23 CST
// 更新内容: 由 crm_object_schema 生成可对外分发的 CRM 字段参考文档。
//          金融类字段的选项集（收款账号、银行、税号、支付宝等）内含真实账号，一律脱敏。
// 用法: npm run docs:crm-schema

import fs from 'node:fs';
import path from 'node:path';

import { createDbConnection, queryRows } from '../server/db.js';
import { loadLocalEnv } from '../server/env.js';

const OUT_DIR = path.resolve('..', 'doc', 'crm-schema');

/** 选项集里可能落进真实账号/税号/地址/法人主体的字段，只保留选项数量。 */
const SENSITIVE = /account|bank|tax|alipay|address|invoice|subject|收款|银行|税号|支付宝|地址|账号|账户|开户|发票|主体/i;

function isSensitive(field) {
  return SENSITIVE.test(field.field_api_name) || SENSITIVE.test(field.label ?? '');
}

function renderOptions(field) {
  const options = Array.isArray(field.options) ? field.options : null;
  if (!options?.length) return '';
  if (isSensitive(field)) return `（已脱敏，共 ${options.length} 项）`;
  const labels = options.map((o) => o?.label).filter(Boolean);
  return labels.length ? labels.join(' \\| ') : '';
}

function renderObject(apiName, fields) {
  const custom = fields.filter((f) => f.is_custom).length;
  const lines = [
    `<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->`,
    '',
    `# ${apiName}`,
    '',
    `字段 ${fields.length} 个，其中自定义字段 ${custom} 个。`,
    '',
    '| 字段 | 名称 | 类型 | 自定义 | 选项 |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const field of fields) {
    lines.push([
      '',
      `\`${field.field_api_name}\``,
      field.label ?? '',
      field.field_type ?? '',
      field.is_custom ? '是' : '',
      renderOptions(field),
      '',
    ].join(' | ').trim());
  }
  return `${lines.join('\n')}\n`;
}

async function main() {
  loadLocalEnv(path.resolve('.'));
  const connection = await createDbConnection();
  try {
    const rows = await queryRows(
      connection,
      `SELECT object_api_name, field_api_name, label, field_type, is_custom, options
       FROM crm_object_schema ORDER BY object_api_name, is_custom, field_api_name`,
    );

    const byObject = new Map();
    for (const row of rows) {
      if (!byObject.has(row.object_api_name)) byObject.set(row.object_api_name, []);
      byObject.get(row.object_api_name).push(row);
    }

    fs.rmSync(OUT_DIR, { recursive: true, force: true });
    fs.mkdirSync(OUT_DIR, { recursive: true });

    const index = [
      '<!-- 由 cockpit/scripts/generate_crm_schema_docs.mjs 生成，请勿手工编辑 -->',
      '',
      '# 纷享销客 CRM 字段参考',
      '',
      '按对象列出可通过 OpenAPI 读取的字段。内容取自 `cgi/crm/v2/object/describe`，**不含任何业务数据**。',
      '',
      '收款账号、银行、税号、支付宝等字段的选项集内含真实账号，已脱敏，只保留选项数量。',
      '',
      '接口调用方式见 [crm-fxiaoke-integration.md](../crm-fxiaoke-integration.md)。',
      '',
      '| 对象 | 字段数 | 自定义字段 |',
      '| --- | --- | --- |',
    ];

    for (const [apiName, fields] of [...byObject].sort()) {
      fs.writeFileSync(path.join(OUT_DIR, `${apiName}.md`), renderObject(apiName, fields));
      index.push(`| [${apiName}](${apiName}.md) | ${fields.length} | ${fields.filter((f) => f.is_custom).length} |`);
    }

    fs.writeFileSync(path.join(OUT_DIR, 'README.md'), `${index.join('\n')}\n`);
    console.log(`wrote ${byObject.size} object files + index to doc/crm-schema/`);
  } finally {
    await connection.end();
  }
}

main().catch((err) => {
  console.error(`生成 CRM 字段文档失败：${err.message}`);
  process.exitCode = 1;
});
