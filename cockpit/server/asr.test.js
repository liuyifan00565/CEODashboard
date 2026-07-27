import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildAsrMessages,
  extractAsrText,
  readAudioRequest,
  resolveAudioFormat,
} from './asr.js';

const serverSource = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const viteSource = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');

test('resolves audio format from header with webm fallback', () => {
  assert.equal(resolveAudioFormat({ headers: { 'x-audio-format': 'mp4' } }), 'mp4');
  assert.equal(resolveAudioFormat({ headers: { 'x-audio-format': 'WAV' } }), 'wav');
  assert.equal(resolveAudioFormat({ headers: { 'x-audio-format': '../etc' } }), 'webm');
  assert.equal(resolveAudioFormat({ headers: {} }), 'webm');
});

test('builds ASR messages with data URI audio and business hotwords', () => {
  const messages = buildAsrMessages('webm', 'QUJD');

  assert.equal(messages[0].role, 'system');
  assert.match(messages[0].content[0].text, /福小客/);
  assert.match(messages[0].content[0].text, /回款/);
  const audio = messages[1].content[0];
  assert.equal(audio.type, 'input_audio');
  assert.equal(audio.input_audio.format, 'webm');
  // 兼容模式要求 data URI 形态,纯 base64 会被上游判为非法 URL。
  assert.equal(audio.input_audio.data, 'data:audio/webm;base64,QUJD');
});

test('extracts transcription from string or array content', () => {
  assert.equal(extractAsrText({ choices: [{ message: { content: ' 本月回款怎么样 ' } }] }), '本月回款怎么样');
  assert.equal(
    extractAsrText({ choices: [{ message: { content: [{ type: 'text', text: '渠道' }, { type: 'text', text: '完成率' }] } }] }),
    '渠道完成率',
  );
  assert.equal(extractAsrText({}), '');
});

test('rejects audio body beyond the limit before buffering it', async () => {
  const request = new EventEmitter();
  request.headers = { 'content-length': '32' };
  await assert.rejects(readAudioRequest(request, 16), /录音过大/);
});

test('rejects streamed audio that grows beyond the limit', async () => {
  const request = new EventEmitter();
  request.headers = {};
  const pending = readAudioRequest(request, 4);
  request.emit('data', Buffer.from('12345'));
  await assert.rejects(pending, /录音过大/);
});

test('buffers streamed audio within the limit', async () => {
  const request = new EventEmitter();
  request.headers = {};
  const pending = readAudioRequest(request, 16);
  request.emit('data', Buffer.from('abc'));
  request.emit('data', Buffer.from('def'));
  request.emit('end');
  assert.equal((await pending).toString('utf8'), 'abcdef');
});

test('registers /api/ai/asr in both production server and vite dev middleware', () => {
  assert.match(serverSource, /\/api\/ai\/asr/);
  assert.match(serverSource, /requireAuth\(handleAiAsrRequest\)/);
  assert.match(viteSource, /\/api\/ai\/asr/);
  assert.match(viteSource, /requireAuth\(handleAiAsrRequest\)/);
});
