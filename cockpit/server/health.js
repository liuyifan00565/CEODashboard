import { createDbConnection } from './db.js';

export async function probeDatabase(connectionFactory = createDbConnection) {
  let connection;
  try {
    connection = await connectionFactory();
    await connection.execute('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    if (connection) {
      try {
        await connection.end();
      } catch {
        // Health status is determined by connection and query success.
      }
    }
  }
}

export async function handleHealthRequest(_req, res, {
  connectionFactory = createDbConnection,
  imageTag = process.env.APP_IMAGE_TAG || 'unknown',
} = {}) {
  const dbReachable = await probeDatabase(connectionFactory);
  res.writeHead(dbReachable ? 200 : 503, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify({
    status: dbReachable ? 'ok' : 'degraded',
    service: 'ceodashboard-cockpit',
    timestamp: new Date().toISOString(),
    aiAvailable: Boolean(process.env.DASHSCOPE_API_KEY || process.env.ALIBABA_API_KEY),
    computeConfigured: Boolean(process.env.COMPUTE_API_BASE_URL && process.env.COMPUTE_API_TOKEN),
    dbReachable,
    imageTag,
  }));
}
