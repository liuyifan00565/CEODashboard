/*
 * 福小客语音问答的唯一挂载组件:内聚麦克风录音、云识别回填、回答播报、小人联动与右 Alt 快捷键。
 * 常驻挂载在宿主根部以便对话框关闭时也能收到快捷键;工具行 UI 经 portal 渲染进对话框的占位节点。
 * 宿主(AIAnalysisWidget)只传通用回调,不感知语音实现;本组件不 import 宿主任何内部模块。
 * 识别默认「确认后发送」;改 AUTO_SEND 为 true 可切换为识别即发送。
 */
import { useEffect, useImperativeHandle, useRef } from 'react';
import { createPortal } from 'react-dom';

import useSpeech from '../lib/voice/useSpeech';
import useVoiceInput, { isVoiceInputSupported } from '../lib/voice/useVoiceInput';
import './VoiceDock.css';

const AUTO_SEND = false;
const HOTKEY_CODE = 'AltRight';
const HOTKEY_TAP_MS = 600;

const NOTICE_CUES = {
  recording: { text: '我在听，您请讲…', action: 'think', duration: 61000 },
  transcribing: { text: '正在识别和整理…', action: 'think', duration: 16000 },
  'warn-limit': { text: '快到时长上限了，到点我会自动收音', action: 'think', duration: 5000 },
  cancelled: { text: '已取消录音', action: 'talk', duration: 1400 },
  denied: { text: '麦克风未授权，您可以直接打字问我', action: 'alert', duration: 5200 },
  'mic-failed': { text: '麦克风启动失败，您可以直接打字问我', action: 'alert', duration: 5200 },
  'too-short': { text: '没听清，请再试一次或直接打字', action: 'alert', duration: 4200 },
  empty: { text: '没听清，请再试一次或直接打字', action: 'alert', duration: 4200 },
  timeout: { text: '识别超时，请再试一次或直接打字', action: 'alert', duration: 5200 },
  'asr-failed': { text: '识别失败，请再试一次或直接打字', action: 'alert', duration: 5200 },
};

const IN_PROGRESS_NOTICES = new Set(['recording', 'transcribing', 'warn-limit']);

function formatTimer(elapsedMs) {
  const total = Math.floor(elapsedMs / 1000);
  const minutes = String(Math.floor(total / 60)).padStart(2, '0');
  const seconds = String(total % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

function findLastAssistantMessage(messages) {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message.role === 'assistant' && message.id !== 'intro' && message.content) return message;
  }
  return null;
}

function micButtonLabels(state) {
  if (state === 'recording') return { title: '点击结束并识别（或按右 Alt）', aria: '结束录音' };
  if (state === 'transcribing') return { title: '正在识别和整理…', aria: '正在识别' };
  return { title: '点击说话，60 秒内（快捷键:右 Alt）', aria: '开始语音提问' };
}

export default function VoiceDock({
  messages,
  loading,
  open,
  businessMonth,
  slot,
  onDraft,
  onSubmit,
  onOpenDialog,
  onCue,
  onMascotTalk,
  onMascotRest,
  ref,
}) {
  const speech = useSpeech();
  const micSupported = isVoiceInputSupported();
  const armedRef = useRef(false);
  const voicePendingRef = useRef(false);
  const lastTranscriptRef = useRef('');
  const lastUserIdRef = useRef('');
  const playedIdRef = useRef('');

  const voice = useVoiceInput({
    onTranscript: (text) => {
      onDraft?.(text);
      voicePendingRef.current = true;
      lastTranscriptRef.current = text;
      if (AUTO_SEND) {
        onSubmit?.(text);
      } else {
        onCue?.('识别好了，您确认后点发送', 'talk', 4200);
      }
    },
    onNotice: (code) => {
      const cue = NOTICE_CUES[code];
      if (cue) onCue?.(cue.text, cue.action, cue.duration);
      if (!IN_PROGRESS_NOTICES.has(code)) onMascotRest?.();
    },
  });

  const speechStopRef = useRef(speech.stop);
  const voiceCancelRef = useRef(voice.cancel);
  speechStopRef.current = speech.stop;
  voiceCancelRef.current = voice.cancel;
  const busyRef = useRef(false);
  busyRef.current = voice.state !== 'idle' || speech.speaking;

  function speakMessage(message) {
    if (!message) return;
    playedIdRef.current = message.id;
    speech.speak(message.content, { onStart: onMascotTalk, onEnd: onMascotRest });
  }

  useImperativeHandle(ref, () => ({
    // 流被中断或出错时同步撤防,避免把半截回答当完整答案自动播报。
    onStreamEnd(reason) {
      if (reason !== 'complete') armedRef.current = false;
    },
    // 录音/识别/播报进行中,供宿主暂停悬浮气泡等旁路交互。
    isBusy() {
      return busyRef.current;
    },
  }), []);

  // 新的 user 消息出现 = 一次提交:取消进行中的录音(含本地简报等不走流的路径);
  // 仅当该消息就是刚识别的原文时武装一次自动播报,其余情况撤防。
  useEffect(() => {
    const lastUser = [...messages].reverse().find((message) => message.role === 'user');
    if (!lastUser || lastUser.id === lastUserIdRef.current) return;
    lastUserIdRef.current = lastUser.id;
    voiceCancelRef.current({ silent: true });
    armedRef.current = voicePendingRef.current && lastUser.content === lastTranscriptRef.current;
    voicePendingRef.current = false;
  }, [messages]);

  // 回答完整落地(流结束或本地简报即时生成)后触发自动播报。
  useEffect(() => {
    if (!armedRef.current || loading) return;
    const last = messages[messages.length - 1];
    if (!last || last.role !== 'assistant' || !last.content || last.id === 'intro') return;
    if (last.id === playedIdRef.current) return;
    armedRef.current = false;
    if (speech.autoSpeak && speech.supported) speakMessage(last);
  });

  // 新一轮流式回答开始:取消录音,并停掉上一条回答的播报,避免新旧声音叠加。
  useEffect(() => {
    if (!loading) return;
    voiceCancelRef.current({ silent: true });
    speechStopRef.current();
  }, [loading]);

  // 切换经营月份 / 关闭对话框:停播报、停录音,并撤防自动播报。
  const monthRef = useRef(businessMonth);
  useEffect(() => {
    if (monthRef.current === businessMonth && open) return;
    monthRef.current = businessMonth;
    armedRef.current = false;
    speechStopRef.current();
    voiceCancelRef.current();
  }, [businessMonth, open]);

  function handleMicClick() {
    if (loading || voice.state === 'transcribing') return;
    if (voice.state === 'recording') {
      voice.stopAndSend();
      return;
    }
    if (speech.speaking) speech.stop();
    voice.start();
  }

  // 右 Alt 快捷键:对话框关着时先打开再开录;录音中再按一次收音送识别。
  function hotkeyToggle() {
    if (loading || voice.state === 'transcribing') return;
    if (voice.state === 'recording') {
      voice.stopAndSend();
      return;
    }
    if (!open) onOpenDialog?.();
    if (speech.speaking) speech.stop();
    voice.start();
  }

  const hotkeyToggleRef = useRef(hotkeyToggle);
  hotkeyToggleRef.current = hotkeyToggle;

  useEffect(() => {
    if (!micSupported) return undefined;
    let downAt = 0;
    let combo = false;

    function onKeyDown(event) {
      if (event.code === HOTKEY_CODE) {
        if (!event.repeat) {
          downAt = Date.now();
          combo = false;
        }
        return;
      }
      // 右 Alt 按住期间按了别的键(如 AltGr 组合输入):不算点按,避免误触发。
      if (downAt) combo = true;
    }

    function onKeyUp(event) {
      if (event.code !== HOTKEY_CODE) return;
      const cleanTap = downAt && !combo && Date.now() - downAt < HOTKEY_TAP_MS;
      downAt = 0;
      if (cleanTap) hotkeyToggleRef.current();
    }

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [micSupported]);

  function handleSpeakerClick() {
    if (voice.state !== 'idle') return;
    if (speech.speaking) {
      speech.stop();
      onMascotRest?.();
      return;
    }
    speakMessage(findLastAssistantMessage(messages));
  }

  const lastAssistant = findLastAssistantMessage(messages);
  const micLabels = micButtonLabels(voice.state);
  if (!micSupported && !speech.supported) return null;
  if (!slot) return null;

  return createPortal(
    <div className="voice-dock" aria-label="语音问答工具">
      {speech.supported && (
        <button
          className={`voice-dock-pill${speech.autoSpeak ? ' voice-dock-pill--on' : ''}`}
          type="button"
          aria-pressed={speech.autoSpeak}
          title={speech.autoSpeak ? '语音提问后自动播报回答，点击关闭' : '自动播报已关闭，点击开启'}
          onClick={() => speech.setAutoSpeak(!speech.autoSpeak)}
        >
          自动播报{speech.autoSpeak ? '开' : '关'}
        </button>
      )}
      {speech.supported && lastAssistant && (!loading || speech.speaking) && (
        <button
          className={`voice-dock-pill${speech.speaking ? ' voice-dock-pill--speaking' : ''}`}
          type="button"
          title={speech.speaking ? '停止播报' : '播报最新一条回答'}
          onClick={handleSpeakerClick}
        >
          {speech.speaking ? '停止播报' : '播报回答'}
        </button>
      )}
      {micSupported && (
        <button
          className={`voice-dock-mic voice-dock-mic--${voice.state}`}
          type="button"
          disabled={loading || voice.state === 'transcribing'}
          aria-busy={voice.state === 'transcribing'}
          title={micLabels.title}
          aria-label={micLabels.aria}
          onClick={handleMicClick}
        >
          {voice.state === 'transcribing' ? (
            <span className="voice-dock-spinner" aria-hidden="true" />
          ) : (
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="9" y="3" width="6" height="11" rx="3" />
              <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
            </svg>
          )}
          {voice.state === 'recording' && (
            <span className="voice-dock-timer">{formatTimer(voice.elapsedMs)}</span>
          )}
        </button>
      )}
    </div>,
    slot,
  );
}
