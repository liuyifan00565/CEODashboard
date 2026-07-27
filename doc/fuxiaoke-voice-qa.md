<!-- Update time: 2026-07-27 CST | Update content: 新增语音润色(qwen-flash)与右 Alt 快捷键;首版为云识别 + 本地播报。 -->

# 福小客语音问答(第一期)

在 AI 经营分析对话框输入区上方新增语音工具行:点麦克风(或在页面任意处轻点右 Alt)说话 → DashScope 云识别 + 小模型润色后回填输入框 → 确认后走现有 `/api/ai/analyze` 提问;语音提问的回答在流式结束后由浏览器本地合成自动播报,打字提问可手动点「播报回答」。

## 交互规则

- 录音:点按开始、再点结束;上限 60 秒,55 秒气泡预警,到限自动截停并送识别(不丢弃);短于 0.5 秒视为误触丢弃。
- 快捷键:页面任意处**轻点右 Alt** 开始录音(对话框关着会先自动打开),再点一次收音送识别;右 Alt 按住期间组合了其他键(如 AltGr 输入)不触发,按住超过 0.6 秒也不触发,避免误触。
- 语音词典:`server/voiceLexicon.js` 维护业务标准词表(页面板块、指标、渠道、版本名等),同时喂给识别热词偏置与润色归一——说得含糊或同音字(「总揽」「智尊版」「许费率」)会归一为标准写法(「总览」「至尊版」「续费率」)。**加词直接改这个文件**;人名等动态词条后续可从数据库注入。
- 识别与润色:转写稿先经 `qwen-flash` 整理成通顺的书面提问(去语气词与重复、保留说话人自我更正后的内容、按词典纠同音字、补标点;只删改不新增,不回答问题),润色失败自动回退原始转写。默认「确认后发送」——润色文本填入输入框,用户按发送才提问;`VoiceDock.jsx` 内 `AUTO_SEND` 常量可切换为识别即发送。识别结果去空白后不足 2 字按「没听清」处理,不回填。
- 播报:语音发起的提问在回答完整结束后自动播报;被「停止」中断或失败的回答不播;打字提问不自动播,可点「播报回答」重听最新一条;「自动播报开/关」持久化在 `localStorage(ceo-dashboard:voice-answer)`。
- 口播稿:`speechText.js` 规则转换(去编号、换行转停顿、约 280 字内在句边界截断),只删减不改写;截断时追加「其余要点请看文字版」;若「数据缺口」段被截掉则强制补一句提示——语音版不得比文字版更笃定。
- 小人联动:录音/识别中为 think + 气泡状态,播报中保持 talk,结束复位;全部复用现有动作 API,不改动作资产。

## 降级链路(全部回落到打字,不影响文本问答)

非安全上下文(无 HTTPS 且非 localhost)不渲染麦克风;权限被拒气泡提示且按钮可重试;识别失败/超时(15 秒)气泡提示;无中文音色或合成失败只出文字;录音中用户发起任何提交则静默取消录音;切换经营月份、关闭对话框、页面切走时停录停播并释放麦克风。

## 技术契约

- 前端:`src/lib/voice/useVoiceInput.js`(MediaRecorder webm/opus 32kbps → POST)、`src/lib/voice/useSpeech.js`(speechSynthesis 分句队列,driver 形态可平滑升级云 TTS)、`src/lib/voice/speechText.js`(纯函数,有单测)、`src/components/VoiceDock.jsx`(唯一语音组件:**常驻挂载**在 AIAnalysisWidget 根部以支持右 Alt 快捷键,工具行 UI 经 portal 渲染进对话框内的占位节点)。宿主 `AIAnalysisWidget.jsx` 仅 `[voice]` 标记接点(import、ref、slot 状态与占位、submit 流结束通知、悬浮气泡闸门、VoiceDock 挂载),合计约 30 行。
- 服务端:`POST /api/ai/asr`(`server/asr.js`,requireAuth):接收 `application/octet-stream` 音频体(上限 8MB,独立二进制读取,不走 51200 字节的 utf8 readBody)+ `x-audio-format` 头(白名单 webm/wav/mp3/mp4/m4a/ogg,默认 webm),代理 DashScope `qwen3-asr-flash`(兼容模式 `chat/completions`,`input_audio` 需 data URI 形态 base64,附业务热词 system 与 `asr_options {enable_itn, language:zh}`),随后用 `qwen-flash` 润色转写稿,返回 `{text, raw}`(text=润色后,raw=原始转写;润色失败时两者相同)。环境变量:复用 `DASHSCOPE_API_KEY`;`DASHSCOPE_ASR_MODEL`、`DASHSCOPE_ASR_BASE_URL`、`DASHSCOPE_POLISH_MODEL` 可覆盖。路由在 `server.js` 与 `vite.config.js` 双注册。
- 实测(2026-07-27):webm/opus 与 wav 均被上游接受;6 秒音频识别延迟约 0.5-0.6 秒,润色再加约 0.4-0.6 秒;识别正确率(含业务词)良好,润色能正确处理语气词与「华东…不对是华南」类自我更正。
- 麦克风依赖安全上下文:本机 localhost 可用;生产 `https://analytics.freecallai.cn/` 已确认 HTTPS。

## 第二期(待老板 WIP 合入后)

云 TTS(`/api/ai/tts` 代理 qwen3-tts-flash SSE,useSpeech driver 替换,失败回退本地合成);VoiceDock 复用进 `AiAnalysisPanel`(KPI 二级弹窗);可选小模型口播摘要(须带数字子集校验)。
