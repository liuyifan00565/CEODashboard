/*
 * 口播稿规则转换:把 AI 书面回答(6-10 条编号要点)转成适合朗读的短稿。
 * 只做删减与重排,零改写,不会引入书面稿之外的数字或结论。
 */

export const SPEECH_MAX_LEN = 280;

const LINE_NUMBERING = /^\s*(?:\d+\s*[、.)．]|[一二三四五六七八九十]+\s*[、.．]|[-•*])\s*/;
const SENTENCE_END = /[。！？!?；;]/;

function stripLineNumbering(raw) {
  return String(raw || '')
    .split(/\r?\n/)
    .map((line) => line.replace(LINE_NUMBERING, '').trim())
    .filter(Boolean)
    .map((line) => (SENTENCE_END.test(line.slice(-1)) ? line : `${line}。`))
    .join('');
}

export function splitSpeechSentences(text) {
  const sentences = [];
  let current = '';
  for (const char of String(text || '')) {
    current += char;
    if (SENTENCE_END.test(char)) {
      if (current.trim()) sentences.push(current.trim());
      current = '';
    }
  }
  if (current.trim()) sentences.push(current.trim());
  return sentences;
}

export function buildSpeechText(raw, maxLen = SPEECH_MAX_LEN) {
  const flattened = stripLineNumbering(raw);
  const sentences = splitSpeechSentences(flattened);
  if (sentences.length === 0) return { text: '', truncated: false };

  const kept = [sentences[0]];
  let length = sentences[0].length;
  for (const sentence of sentences.slice(1)) {
    if (length + sentence.length > maxLen) break;
    kept.push(sentence);
    length += sentence.length;
  }

  const truncated = kept.length < sentences.length;
  let text = kept.join('');
  if (truncated) {
    text += '其余要点请看文字版。';
  }
  if (flattened.includes('数据缺口') && !text.includes('数据缺口')) {
    text += '本次分析存在数据缺口，详见文字说明。';
  }
  return { text, truncated };
}
