import fs from 'node:fs/promises';
import path from 'node:path';

import { parseCompanyRevenueWorkbook, persistCompanyRevenue } from './companyRevenueImport.js';
import { createDbConnection } from './db.js';
import { loadLocalEnv } from './env.js';

const filePath = process.argv.slice(2).find((arg) => !arg.startsWith('--'));
if (!filePath) {
  console.error('Usage: node server/importCompanyRevenue.js <workbook.xlsx>');
  process.exit(1);
}

loadLocalEnv(path.resolve('.'));
const parsed = parseCompanyRevenueWorkbook(await fs.readFile(filePath), path.basename(filePath));
const connection = await createDbConnection();
try {
  console.log(JSON.stringify(await persistCompanyRevenue(connection, parsed), null, 2));
} finally {
  await connection.end();
}
