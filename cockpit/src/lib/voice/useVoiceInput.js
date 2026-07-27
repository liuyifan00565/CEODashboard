/*
 * 语音输入 hook:录音(MediaRecorder, webm/opus)→ POST /api/ai/asr 云识别 → 回调识别文本。
 * 自包含,不感知宿主组件;任何失败都回落到打字,不影响现有输入链路。
 * sessionRef 递增作废「授权等待中/识别在途」的旧流程,防止取消或卸载后麦克风残留占用。
 */
import { useEffect, useRef, useState } from 'react';

import { authAwareFetch } from '../auth';

export const MAX_RECORD_MS = 60000;
export const RECORD_WARN_MS = MAX_RECORD_MS - 5000;
const MIN_RECORD_MS = 500;
const ASR_TIMEOUT_MS = 15000;
const MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];

export function isVoiceInputSupported() {
  return typeof window !== 'undefined'
    && window.isSecureContext
    && Boolean(navigator.mediaDevices?.getUserMedia)
    && typeof window.MediaRecorder === 'function';
}

function pickMimeType() {
  return MIME_CANDIDATES.find((mime) => window.MediaRecorder.isTypeSupported(mime)) || '';
}

function formatFromMime(mime) {
  return mime.includes('mp4') ? 'mp4' : 'webm';
}

export default function useVoiceInput({ onTranscript, onNotice }) {
  const [state, setState] = useState('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const stateRef = useRef('idle');
  const sessionRef = useRef(0);
  const pendingRef = useRef(false);
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const startedAtRef = useRef(0);
  const timerRef = useRef(null);
  const warnedRef = useRef(false);
  const discardRef = useRef(false);
  const discardSilentRef = useRef(false);
  const abortRef = useRef(null);
  const onTranscriptRef = useRef(onTranscript);
  const onNoticeRef = useRef(onNotice);
  onTranscriptRef.current = onTranscript;
  onNoticeRef.current = onNotice;

  function moveTo(next) {
    stateRef.current = next;
    setState(next);
  }

  function releaseStream() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  function clearTimer() {
    clearInterval(timerRef.current);
    timerRef.current = null;
  }

  async function transcribe(blob, format) {
    const session = sessionRef.current;
    moveTo('transcribing');
    onNoticeRef.current?.('transcribing');
    const controller = new AbortController();
    abortRef.current = controller;
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, ASR_TIMEOUT_MS);

    try {
      const response = await authAwareFetch('/api/ai/asr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream', 'x-audio-format': format },
        body: blob,
        signal: controller.signal,
      });
      if (!response.ok) {
        let detail = '';
        try {
          detail = (await response.json())?.error || '';
        } catch {
          detail = '';
        }
        throw new Error(detail || `语音识别接口返回 ${response.status}`);
      }
      const text = String((await response.json())?.text || '').trim();
      if (sessionRef.current !== session) return;
      if (text.replace(/\s/g, '').length < 2) {
        onNoticeRef.current?.('empty');
      } else {
        onTranscriptRef.current?.(text);
      }
    } catch (err) {
      if (sessionRef.current !== session) return;
      if (err.name === 'AbortError') {
        // 非超时的 abort 是用户/宿主取消,由 cancel() 决定是否提示,这里静默收尾。
        if (timedOut) onNoticeRef.current?.('timeout');
      } else {
        onNoticeRef.current?.('asr-failed', err.message);
      }
    } finally {
      clearTimeout(timeout);
      if (abortRef.current === controller) abortRef.current = null;
      if (sessionRef.current === session) moveTo('idle');
    }
  }

  async function start() {
    if (recorderRef.current || pendingRef.current) return;
    pendingRef.current = true;
    const session = sessionRef.current;

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    } catch (err) {
      pendingRef.current = false;
      if (sessionRef.current !== session) return;
      onNoticeRef.current?.(err.name === 'NotAllowedError' ? 'denied' : 'mic-failed', err.message);
      return;
    }
    // 授权等待期间被取消/卸载:立即归还麦克风,不再进入录音态。
    if (sessionRef.current !== session) {
      stream.getTracks().forEach((track) => track.stop());
      pendingRef.current = false;
      return;
    }

    const mimeType = pickMimeType();
    let recorder;
    try {
      recorder = new window.MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 32000 } : undefined);
    } catch (err) {
      stream.getTracks().forEach((track) => track.stop());
      pendingRef.current = false;
      onNoticeRef.current?.('mic-failed', err.message);
      return;
    }

    streamRef.current = stream;
    recorderRef.current = recorder;
    pendingRef.current = false;
    chunksRef.current = [];
    discardRef.current = false;
    discardSilentRef.current = false;
    warnedRef.current = false;
    startedAtRef.current = Date.now();
    setElapsedMs(0);
    moveTo('recording');
    onNoticeRef.current?.('recording');

    recorder.ondataavailable = (event) => {
      if (event.data?.size) chunksRef.current.push(event.data);
    };
    recorder.onstop = () => {
      const durationMs = Date.now() - startedAtRef.current;
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType || 'audio/webm' });
      chunksRef.current = [];
      recorderRef.current = null;
      releaseStream();
      clearTimer();

      if (discardRef.current || durationMs < MIN_RECORD_MS || !blob.size) {
        moveTo('idle');
        if (discardRef.current) {
          if (!discardSilentRef.current) onNoticeRef.current?.('cancelled');
        } else {
          onNoticeRef.current?.('too-short');
        }
        return;
      }
      transcribe(blob, formatFromMime(blob.type));
    };
    recorder.start();

    timerRef.current = setInterval(() => {
      const elapsed = Date.now() - startedAtRef.current;
      setElapsedMs(elapsed);
      if (!warnedRef.current && elapsed >= RECORD_WARN_MS) {
        warnedRef.current = true;
        onNoticeRef.current?.('warn-limit');
      }
      // 到达上限自动截停并照常送识别,不丢弃已录内容。
      if (elapsed >= MAX_RECORD_MS) stopAndSend();
    }, 250);
  }

  function stopAndSend() {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;
    recorder.stop();
  }

  function cancel({ silent = false } = {}) {
    sessionRef.current += 1;
    abortRef.current?.abort();
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      discardRef.current = true;
      discardSilentRef.current = silent;
      recorder.stop();
      return;
    }
    if (stateRef.current === 'transcribing' && !silent) onNoticeRef.current?.('cancelled');
    if (stateRef.current !== 'idle') moveTo('idle');
  }

  const cancelRef = useRef(cancel);
  cancelRef.current = cancel;

  useEffect(() => {
    function onHidden() {
      if (document.visibilityState === 'hidden') cancelRef.current();
    }
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      cancelRef.current({ silent: true });
    };
  }, []);

  return { state, elapsedMs, start, stopAndSend, cancel };
}
