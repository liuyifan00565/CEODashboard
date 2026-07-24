import test from 'node:test';
import assert from 'node:assert/strict';

import { readAiAnalysisStream } from './aiAnalyze.js';

function streamingResponse(chunks) {
  let index = 0;
  return {
    body: {
      getReader() {
        return {
          async read() {
            if (index >= chunks.length) return { done: true, value: undefined };
            const value = Buffer.from(chunks[index]);
            index += 1;
            return { done: false, value };
          },
        };
      },
    },
  };
}

test('reads all AI analysis chunks and returns the complete text', async () => {
  const chunks = [];
  const output = await readAiAnalysisStream(
    streamingResponse(['【经营结论】\n', '· 回款事实已生成。']),
    (chunk) => chunks.push(chunk),
  );
  assert.equal(output, '【经营结论】\n· 回款事实已生成。');
  assert.equal(chunks.join(''), output);
});

test('treats an empty successful AI stream as an error instead of a blank message', async () => {
  await assert.rejects(
    readAiAnalysisStream(streamingResponse([]), () => {}),
    /AI 分析未返回正文，请重试/,
  );
});

test('preserves AbortError semantics when an AI stream is intentionally stopped', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    readAiAnalysisStream(streamingResponse([]), () => {}, controller.signal),
    (error) => error?.name === 'AbortError',
  );
});
