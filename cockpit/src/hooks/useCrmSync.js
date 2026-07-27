import { useCallback, useEffect, useRef, useState } from 'react';

import { fetchCrmSyncStatus, startCrmSync } from '../data/crmSyncApi.js';

const POLL_INTERVAL_MS = 2000;
const TERMINAL_STATUSES = new Set(['success', 'partial', 'failed', 'interrupted']);

function initialSnapshot() {
  return {
    confirmationOpen: false,
    starting: false,
    error: null,
    sync: null,
  };
}

export function createCrmSyncPollingController({
  enabled = true,
  fetchStatus = fetchCrmSyncStatus,
  startSync = startCrmSync,
  onChange = () => {},
  onComplete = () => {},
  completedRunIds = new Set(),
  schedule = globalThis.setTimeout,
  clearTimer = globalThis.clearTimeout,
} = {}) {
  let disposed = false;
  let timer = null;
  let snapshot = initialSnapshot();
  let statusRequestGeneration = 0;

  function update(patch) {
    if (disposed) return;
    snapshot = { ...snapshot, ...patch };
    onChange(snapshot);
  }

  function clearPollingTimer() {
    if (timer === null) return;
    clearTimer(timer);
    timer = null;
  }

  function schedulePoll() {
    if (disposed || snapshot.sync?.status !== 'running' || timer !== null) return;
    timer = schedule(async () => {
      timer = null;
      await refresh();
    }, POLL_INTERVAL_MS);
  }

  function acceptSync(sync, { invalidateStatusRequests = false } = {}) {
    if (disposed) return;
    if (invalidateStatusRequests) statusRequestGeneration += 1;
    update({ sync, error: null });
    if (sync?.status === 'running') {
      schedulePoll();
      return;
    }
    clearPollingTimer();
    if (TERMINAL_STATUSES.has(sync?.status) && sync?.runId != null && !completedRunIds.has(sync.runId)) {
      completedRunIds.add(sync.runId);
      onComplete(sync);
    }
  }

  async function refresh() {
    if (disposed) return;
    const requestGeneration = ++statusRequestGeneration;
    try {
      const sync = await fetchStatus();
      if (disposed || requestGeneration !== statusRequestGeneration) return;
      acceptSync(sync);
    } catch (error) {
      if (disposed || requestGeneration !== statusRequestGeneration) return;
      update({ error });
      schedulePoll();
    }
  }

  async function confirmStart() {
    if (disposed || snapshot.starting) return;
    update({ starting: true, error: null });
    try {
      const sync = await startSync();
      if (disposed) return;
      update({ starting: false, confirmationOpen: false });
      acceptSync(sync, { invalidateStatusRequests: true });
    } catch (error) {
      if (disposed) return;
      const conflictSync = error?.status === 409 ? error?.details?.sync : null;
      if (conflictSync) {
        update({ starting: false, confirmationOpen: false, error: null });
        acceptSync(conflictSync, { invalidateStatusRequests: true });
        return;
      }
      update({ starting: false, error });
    }
  }

  return {
    getSnapshot: () => snapshot,
    start: async () => { if (enabled) await refresh(); },
    refresh,
    openConfirmation: () => update({ confirmationOpen: true, error: null }),
    closeConfirmation: () => update({ confirmationOpen: false, error: null }),
    confirmStart,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      clearPollingTimer();
    },
  };
}

export function useCrmSync({ enabled = true, onComplete, completedRunIds } = {}) {
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const controllerRef = useRef(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const controller = createCrmSyncPollingController({
      enabled,
      completedRunIds,
      onChange: setSnapshot,
      onComplete: (sync) => onCompleteRef.current?.(sync),
    });
    controllerRef.current = controller;
    setSnapshot(controller.getSnapshot());
    controller.start();
    return () => {
      controller.dispose();
      if (controllerRef.current === controller) controllerRef.current = null;
    };
  }, [enabled, completedRunIds]);

  const invoke = useCallback((action) => (...args) => controllerRef.current?.[action](...args), []);

  return {
    ...snapshot,
    openConfirmation: invoke('openConfirmation'),
    closeConfirmation: invoke('closeConfirmation'),
    confirmStart: invoke('confirmStart'),
  };
}
