/*
 * /api/ai/asr:接收浏览器录音(二进制 octet-stream),代理 DashScope qwen3-asr-flash 同步识别。
 * 与 dashscope.js 的 chat 代理同构、复用同一 API key;音频体较大,不走 utf8 readBody,
 * 按 adminDataWorkbook 的二进制读取范式自带上限。
 */

const DEFAULT_ASR_MODEL = 'qwen3-asr-flash';
const DEFAULT_BASE_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1';
const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 20000;

// 识别热词:提高业务专名命中率;qwen3-asr-flash 通过 system 文本携带上下文。
const ASR_CONTEXT_PROMPT = '这是 CEO 经营驾驶舱里的中文语音提问。业务热词：福小客、回款、续费率、增购包、算力、渠道、ROI、目标完成率、经营简报、版本构成。';

const AUDIO_MIME_BY_FORMAT = {
  webm: 'audio/webm',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  mp4: 'audio/mp4',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
};

function writeJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

export function resolveAudioFormat(req) {
  const raw = String(req.headers?.['x-audio-format'] || '').trim().toLowerCase();
  return AUDIO_MIME_BY_FORMAT[raw] ? raw : 'webm';
}

export function readAudioRequest(req, limitBytes = MAX_AUDIO_BYTES) {
  return new Promise((resolve, reject) => {
    const contentLength = Number(req.headers?.['content-length']);
    if (Number.isFinite(contentLength) && contentLength > limitBytes) {
      req.resume?.();
      reject(new Error('录音过大，请缩短后重试'));
      return;
    }
    const chunks = [];
    let size = 0;
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > limitBytes) {
        chunks.length = 0;
        fail(new Error('录音过大，请缩短后重试'));
        req.resume?.();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('error', fail);
  });
}

export function buildAsrMessages(format, audioBase64) {
  // DashScope 兼容模式要求 data URI 形态的 base64(纯 base64 会被判为非法 URL,期0 已实测)。
  return [
    { role: 'system', content: [{ type: 'text', text: ASR_CONTEXT_PROMPT }] },
    {
      role: 'user',
      content: [{
        type: 'input_audio',
        input_audio: {
          data: `data:${AUDIO_MIME_BY_FORMAT[format]};base64,${audioBase64}`,
          format,
        },
      }],
    },
  ];
}

export function extractAsrText(data) {
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((item) => (typeof item === 'string' ? item : item?.text || ''))
      .join('')
      .trim();
  }
  return '';
}

function getAsrConfig() {
  return {
    apiKey: process.env.DASHSCOPE_API_KEY || process.env.ALIBABA_API_KEY || '',
    model: process.env.DASHSCOPE_ASR_MODEL || DEFAULT_ASR_MODEL,
    baseUrl: (process.env.DASHSCOPE_ASR_BASE_URL || process.env.DASHSCOPE_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, ''),
  };
}

export async function handleAiAsrRequest(req, res) {
  if (req.method !== 'POST') {
    writeJson(res, 405, { error: '只支持 POST 请求' });
    return;
  }

  const format = resolveAudioFormat(req);
  let audio;
  try {
    audio = await readAudioRequest(req);
  } catch (err) {
    writeJson(res, 400, { error: err.message });
    return;
  }
  if (!audio.length) {
    writeJson(res, 400, { error: '没有收到音频数据' });
    return;
  }

  const { apiKey, model, baseUrl } = getAsrConfig();
  if (!apiKey) {
    writeJson(res, 500, { error: '缺少 DASHSCOPE_API_KEY，请在服务端环境变量或 .env.local 中配置。' });
    return;
  }

  const controller = new AbortController();
  // 请求体读完后 req 的 'close' 已发出且不会重放,断连要监听 res 侧。
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, UPSTREAM_TIMEOUT_MS);

  try {
    const upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: buildAsrMessages(format, audio.toString('base64')),
        stream: false,
        asr_options: { enable_itn: true, language: 'zh' },
      }),
      signal: controller.signal,
    });
    if (!upstream.ok) {
      const detail = await upstream.text();
      writeJson(res, upstream.status, { error: `语音识别接口返回错误：${detail || upstream.statusText}` });
      return;
    }
    const data = await upstream.json();
    writeJson(res, 200, { text: extractAsrText(data) });
  } catch (err) {
    if (err.name === 'AbortError') {
      if (timedOut && !res.writableEnded) writeJson(res, 504, { error: '语音识别超时，请重试' });
      return;
    }
    console.error('AI ASR upstream error:', err);
    writeJson(res, 502, { error: '语音识别请求失败，请稍后重试' });
  } finally {
    clearTimeout(timeout);
  }
}
