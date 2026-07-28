import fs from 'node:fs/promises';
import path from 'node:path';

import { parseCompanyRevenueWorkbook, persistCompanyRevenue, selectCompanyRevenueMonths } from './companyRevenueImport.js';
import { createDbConnection } from './db.js';
import { loadLocalEnv } from './env.js';

const args = process.argv.slice(2);
const filePath = args.find((arg) => !arg.startsWith('--'));
if (!filePath) {
  console.error('Usage: node server/importCompanyRevenue.js <workbook.xlsx> [--months=YYYY-MM,YYYY-MM]');
  process.exit(1);
}
const monthsArg = args.find((arg) => arg.startsWith('--months='));
const months = monthsArg ? monthsArg.slice('--months='.length).split(',').map((month) => month.trim()).filter(Boolean) : null;

loadLocalEnv(path.resolve('.'));
const workbook = parseCompanyRevenueWorkbook(await fs.readFile(filePath), path.basename(filePath));
const parsed = months ? selectCompanyRevenueMonths(workbook, months) : workbook;
const connection = await createDbConnection();
try {
  console.log(JSON.stringify(await persistCompanyRevenue(connection, parsed), null, 2));
} finally {
  await connection.end();
}
