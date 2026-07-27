import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildSpeechText, splitSpeechSentences, SPEECH_MAX_LEN } from './speechText.js';

test('splits sentences on Chinese terminators and keeps the tail', () => {
  assert.deepEqual(
    splitSpeechSentences('本月回款一千万。目标完成率八成！还差两百万'),
    ['本月回款一千万。', '目标完成率八成！', '还差两百万'],
  );
});

test('strips list numbering and reads lines as sentences', () => {
  const { text } = buildSpeechText('1、本月回款一千万\n2、目标完成率八成\n- 华东渠道领先');

  assert.equal(text, '本月回款一千万。目标完成率八成。华东渠道领先。');
});

test('keeps the first sentence intact and truncates at sentence boundaries', () => {
  const first = `经营结论：${'回款'.repeat(20)}。`;
  const filler = Array.from({ length: 40 }, (_, i) => `${i + 1}. 要点${'很长'.repeat(10)}`).join('\n');
  const { text, truncated } = buildSpeechText(`${first}\n${filler}`);

  assert.equal(truncated, true);
  assert.ok(text.startsWith(first));
  assert.ok(text.includes('其余要点请看文字版'));
  assert.ok(text.length <= SPEECH_MAX_LEN + 40);
});

test('never sounds more certain than the written version about data gaps', () => {
  const report = `经营结论：本月回款一千万。\n${'其他要点。'.repeat(60)}\n数据缺口：缺少独立日销售额。`;
  const { text } = buildSpeechText(report);

  assert.ok(text.includes('数据缺口'));
});

test('returns empty result for empty input', () => {
  assert.deepEqual(buildSpeechText(''), { text: '', truncated: false });
});
