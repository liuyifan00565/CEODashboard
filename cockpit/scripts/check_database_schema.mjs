import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadLocalEnv } from '../server/env.js';
import { verifyDatabaseSchema } from '../server/schemaVersion.js';

const cockpitRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadLocalEnv(cockpitRoot);

verifyDatabaseSchema()
  .then(() => console.log('Database schema is current.'))
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
