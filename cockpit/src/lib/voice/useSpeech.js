/*
 * 语音播报 hook:第一期用浏览器 speechSynthesis(离线、零成本),
 * 内部保持 driver 形态(start/cancel),后续可平滑替换为服务端云 TTS。
 * 口播稿由 speechText.js 规则转换,分句逐句入队,规避长语句静默中断并让停止即时生效。
 */
import { useEffect, useRef, useState } from 'react';

import { buildSpeechText, splitSpeechSentences } from './speechText';

export const AUTO_SPEAK_STORAGE_KEY = 'ceo-dashboard:voice-answer';

export function isSpeechSupported() {
  return typeof window !== 'undefined'
    && 'speechSynthesis' in window
    && typeof window.SpeechSynthesisUtterance === 'function';
}

function readAutoSpeak() {
  try {
    return window.localStorage.getItem(AUTO_SPEAK_STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

function pickChineseVoice() {
  const voices = window.speechSynthesis.getVoices();
  return voices.find((voice) => /xiaoxiao/i.test(voice.name))
    || voices.find((voice) => /^zh/i.test(voice.lang))
    || null;
}

export default function useSpeech() {
  const [speaking, setSpeaking] = useState(false);
  const [autoSpeak, setAutoSpeakState] = useState(readAutoSpeak);
  const generationRef = useRef(0);
  const onEndRef = useRef(null);

  function setAutoSpeak(next) {
    setAutoSpeakState(next);
    try {
      window.localStorage.setItem(AUTO_SPEAK_STORAGE_KEY, next ? 'on' : 'off');
    } catch {
      // 存储不可用时开关只在当前会话生效。
    }
  }

  function finish(generation) {
    if (generationRef.current !== generation) return;
    setSpeaking(false);
    const onEnd = onEndRef.current;
    onEndRef.current = null;
    onEnd?.();
  }

  // 中段句子出错时终止整次播报:递增代数并清空队列,让状态与实际发声同步结束。
  function abortPlayback(generation) {
    if (generationRef.current !== generation) return;
    generationRef.current += 1;
    window.speechSynthesis.cancel();
    setSpeaking(false);
    const onEnd = onEndRef.current;
    onEndRef.current = null;
    onEnd?.();
  }

  function stop() {
    generationRef.current += 1;
    if (isSpeechSupported()) window.speechSynthesis.cancel();
    setSpeaking(false);
    const onEnd = onEndRef.current;
    onEndRef.current = null;
    onEnd?.();
  }

  function speak(rawText, { onStart, onEnd } = {}) {
    if (!isSpeechSupported()) return false;
    stop();

    const { text } = buildSpeechText(rawText);
    const sentences = splitSpeechSentences(text);
    if (sentences.length === 0) return false;

    const voice = pickChineseVoice();
    if (!voice) return false;

    const generation = generationRef.current;
    onEndRef.current = onEnd || null;
    setSpeaking(true);
    onStart?.();

    sentences.forEach((sentence, index) => {
      const utterance = new window.SpeechSynthesisUtterance(sentence);
      utterance.voice = voice;
      utterance.lang = voice.lang || 'zh-CN';
      utterance.rate = 1;
      if (index === sentences.length - 1) {
        utterance.onend = () => finish(generation);
      }
      utterance.onerror = () => abortPlayback(generation);
      window.speechSynthesis.speak(utterance);
    });
    return true;
  }

  const stopRef = useRef(stop);
  stopRef.current = stop;

  useEffect(() => {
    if (!isSpeechSupported()) return undefined;
    // 预热音色列表:部分浏览器首次 getVoices 为空,voiceschanged 后才可用。
    window.speechSynthesis.getVoices();
    const warm = () => window.speechSynthesis.getVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', warm);
    const onBeforeUnload = () => window.speechSynthesis.cancel();
    window.addEventListener('beforeunload', onBeforeUnload);
    // 页面切走时停播,避免后台标签页继续外放。
    const onHidden = () => {
      if (document.visibilityState === 'hidden') stopRef.current();
    };
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', warm);
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('visibilitychange', onHidden);
      stopRef.current();
    };
  }, []);

  return { supported: isSpeechSupported(), speaking, autoSpeak, setAutoSpeak, speak, stop };
}
