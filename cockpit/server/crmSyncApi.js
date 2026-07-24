import { sendJson } from './auth.js';
import { crmSyncService } from './crmSyncService.js';

function serviceFrom(dependencies) {
  return dependencies?.crmSyncService ?? crmSyncService;
}

function sendInternalError(res) {
  sendJson(res, 500, {
    ok: false,
    error: 'CRM sync request failed.',
    code: 'CRM_SYNC_INTERNAL_ERROR',
  });
}

async function sendStartError(res, error, service) {
  if (error?.code === 'CRM_SYNC_CONFLICT') {
    try {
      const sync = await service.getStatus();
      sendJson(res, 409, {
        ok: false,
        error: 'CRM sync is already running.',
        code: 'CRM_SYNC_CONFLICT',
        sync,
      });
    } catch {
      sendInternalError(res);
    }
    return;
  }

  if (error?.code === 'CRM_SYNC_NOT_CONFIGURED') {
    sendJson(res, 503, {
      ok: false,
      error: 'CRM sync is not configured.',
      code: 'CRM_SYNC_NOT_CONFIGURED',
    });
    return;
  }

  sendInternalError(res);
}

export async function handleCrmSyncStartRequest(req, res, dependencies) {
  const service = serviceFrom(dependencies);
  try {
    const sync = await service.start({ actorUserId: req.user?.id });
    sendJson(res, 202, { ok: true, sync });
  } catch (error) {
    await sendStartError(res, error, service);
  }
}

export async function handleCrmSyncStatusRequest(req, res, dependencies) {
  const service = serviceFrom(dependencies);
  try {
    const sync = await service.getStatus();
    sendJson(res, 200, { ok: true, sync });
  } catch {
    sendInternalError(res);
  }
}
