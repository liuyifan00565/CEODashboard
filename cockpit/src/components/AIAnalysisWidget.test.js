// 更新时间: 2026-07-17 19:20:00 CST
// 更新内容: 覆盖 AI 经营月份上下文、月份级缓存，以及积分最新外部同步口径。
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const componentSource = readFileSync(new URL('./AIAnalysisWidget.jsx', import.meta.url), 'utf8');
const componentCss = readFileSync(new URL('./AIAnalysisWidget.css', import.meta.url), 'utf8');
const hoverCueSource = readFileSync(new URL('../lib/hoverCue.js', import.meta.url), 'utf8');
const indexCss = readFileSync(new URL('../index.css', import.meta.url), 'utf8');
const componentCode = stripSourceComments(componentSource);

function stripSourceComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function themeBlock(theme) {
  const selector = theme === 'dark' ? ':root,\\s*\\n:root\\[data-theme="dark"\\]' : ':root\\[data-theme="light"\\]';
  const match = indexCss.match(new RegExp(`${selector}\\{(?<body>[\\s\\S]*?)\\n\\}`));
  assert.ok(match?.groups?.body, `${theme} theme block should exist`);
  return match.groups.body;
}

test('uses the 2D mascot sprite stage for the AI launcher', () => {
  const stageInvocation = componentCode.match(/<MascotSpriteStage\b[\s\S]*?\/>/)?.[0] ?? '';
  const actionState = componentCode.match(/const\s*\[\s*([A-Za-z_$][\w$]*)\s*,\s*[A-Za-z_$][\w$]*\s*\]\s*=\s*useState\(\s*MASCOT_ACTIONS\.idle\s*\)/);

  assert.match(componentCode, /MascotSpriteStage/);
  assert.ok(stageInvocation, 'AI launcher should render MascotSpriteStage');
  assert.ok(actionState, 'AIAnalysisWidget should own the mascot action state');
  assert.doesNotMatch(componentCode, /spinToken/);
  assert.doesNotMatch(componentCode, /setSpinToken/);
  assert.match(componentCode, /ai-orb/);
  assert.match(stageInvocation, new RegExp(`\\b(?:action|mascotAction)=\\{\\s*${actionState[1]}\\s*\\}`));
  assert.match(stageInvocation, /\bcontext=\{context\}/);
  assert.match(stageInvocation, /\b(?:analysisActive|active|analyzing)=\{\s*(?:open\s*\|\|\s*loading|loading\s*\|\|\s*open)\s*\}/);
  assert.match(componentCode, /aria-label=\{[^}]*open[^}]*\}/);
  assert.match(componentCode, /aria-expanded=\{open\}/);
  assert.doesNotMatch(componentCode, /onPointerMove=/);
  assert.doesNotMatch(componentCode, /onMouseEnter=/);
  assert.doesNotMatch(componentCode, /onMouseLeave=/);
  assert.match(componentCode, /onClick=\{[^}]+\}/);
  assert.doesNotMatch(componentCode, /Mascot3DStage|mascot-3d-stage|\.glb|useGLTF|Canvas/);
  assert.doesNotMatch(componentCode, /\/assets\/mascot\//);
});

test('keeps the mascot anchored instead of tracking cursor movement', () => {
  assert.doesNotMatch(componentSource, /function handleMascotPointerMove/);
  assert.doesNotMatch(componentSource, /setMascotPointer/);
  assert.doesNotMatch(componentSource, /onPointerMove=/);
  assert.doesNotMatch(componentSource, /setMascotAction\(MASCOT_ACTIONS\.wave\);/);
});

test('plays a visible greeting wave shortly after the launcher first mounts', () => {
  assert.match(componentSource, /const GREETING_WAVE_DELAY = 240;/);
  assert.match(componentSource, /const GREETING_WAVE_DURATION = 1200;/);
  assert.match(componentSource, /const greetingWaveTimerRef = useRef\(null\);/);
  assert.match(componentSource, /clearTimeout\(greetingWaveTimerRef\.current\);/);
  assert.match(componentSource, /greetingWaveTimerRef\.current = window\.setTimeout\(\(\) => \{/);
  assert.match(componentSource, /playMascotAction\(MASCOT_ACTIONS\.wave,\s*GREETING_WAVE_DURATION,\s*false\);/);
  assert.doesNotMatch(componentSource, /onMouseEnter=\{[^}]*wave/);
});

test('shows one factual business brief per browser session and business month', () => {
  assert.match(componentSource, /import \{ buildBusinessBrief \} from '\.\.\/lib\/businessBrief';/);
  assert.match(componentSource, /const BUSINESS_BRIEF_DELAY = 1800;/);
  assert.match(componentSource, /const BUSINESS_BRIEF_DURATION = 7200;/);
  assert.match(componentSource, /const BUSINESS_BRIEF_STORAGE_PREFIX = 'ceo-dashboard:business-brief';/);
  assert.match(componentSource, /const \[bubbleCue,\s*setBubbleCue\] = useState\(null\);/);
  assert.match(componentSource, /const \[bubbleVisible,\s*setBubbleVisible\] = useState\(false\);/);
  assert.match(componentSource, /const businessBriefTimerRef = useRef\(null\);/);
  assert.match(componentSource, /const businessBriefShownRef = useRef\(new Set\(\)\);/);
  assert.match(componentSource, /const showCompanionCueRef = useRef\(null\);/);
  assert.match(componentSource, /buildBusinessBrief\(snapshot\)/);
  assert.match(componentSource, /window\.sessionStorage\.getItem\(storageKey\)/);
  assert.match(componentSource, /window\.sessionStorage\.setItem\(storageKey, 'shown'\)/);
  assert.match(componentSource, /businessBriefShownRef\.current\.has\(storageKey\)/);
  assert.match(componentSource, /businessBriefShownRef\.current\.add\(storageKey\)/);
  assert.match(componentSource, /showCompanionCueRef\.current\?\.\(\s*\{ text: businessBrief\.text, action: MASCOT_ACTIONS\.talk \},\s*\{\s*openDialog: false,\s*duration: BUSINESS_BRIEF_DURATION,\s*\},\s*\);/s);
  assert.match(componentSource, /className=\{`ai-bubble\$\{bubbleVisible \? ' ai-bubble--visible' : ''\}`\}/);
  assert.doesNotMatch(componentSource, /DEFAULT_BUBBLE_INTERVAL|getIdleCompanionCue|idlePromptIndexRef|window\.setInterval/);
  assert.doesNotMatch(componentSource, /ai-bubble-name/);
});

test('includes CEO quick analysis prompts and deterministic dashboard data in the AI snapshot', () => {
  assert.match(componentSource, /label: '经营简报'/);
  assert.match(componentSource, /label: '经营报告'/);
  assert.match(componentSource, /label: '渠道与版本'/);
  assert.match(componentSource, /label: '业绩与积分'/);
  assert.match(componentSource, /当前所选经营月份/);
  assert.match(componentSource, /事实、可能原因、数据缺口和下一步动作/);
  assert.match(componentSource, /续费观察/);
  assert.doesNotMatch(componentSource, /续费风险/);
  assert.match(componentSource, /OPERATING_OVERVIEW_METRICS/);
  assert.match(componentSource, /COMPUTE_OVERVIEW/);
  assert.match(componentSource, /COMPUTE_USAGE_TREND/);
  assert.match(componentSource, /getRenewalModalData/);
  assert.match(componentSource, /operating: OPERATING_OVERVIEW_METRICS/);
  assert.match(componentSource, /compute: computeReady/);
  assert.match(componentSource, /renewal: getRenewalModalData\('all', 'month', 'all'\)\.overview/);
  assert.doesNotMatch(componentSource, /RENEWAL_OVERVIEW/);
});

test('only exposes compute values to Qwen after external compute data is ready', () => {
  assert.match(componentSource, /function buildDashboardSnapshot\(activeMenu, dim, channelKey, computeDataState, businessMonth\)/);
  assert.match(componentSource, /const computeReady = computeDataState\?\.status === 'ready';/);
  assert.match(componentSource, /compute: computeReady\s*\?\s*\{\s*status: 'ready',\s*scope: 'latest-external-sync',\s*overview: COMPUTE_OVERVIEW,\s*usageTrend: COMPUTE_USAGE_TREND,\s*\}\s*:\s*\{/s);
  assert.match(componentSource, /status: computeDataState\?\.status \|\| 'idle'/);
  assert.match(componentSource, /dataGap: computeDataState\?\.error \|\| '外部积分数据尚未就绪'/);
  assert.match(componentSource, /buildDashboardSnapshot\(activeMenu, dim, channelKey, computeDataState, businessMonth\)/);
  assert.match(componentSource, /meta: \{ \.\.\.META, businessMonth: resolvedBusinessMonth \}/);
  assert.match(componentSource, /businessScope: META\.isHistorical \? 'historical' : 'latest'/);
  assert.match(componentSource, /\[activeMenu, dim, channelKey, computeDataState, businessMonth\]/);
  assert.match(componentSource, /useEffect\(\(\) => \{\s*abortRef\.current\?\.abort\(\);[\s\S]*?hoverCueCacheRef\.current\.clear\(\);[\s\S]*?\}, \[businessMonth\]\);/);
});

test('falls back to local business brief instead of showing raw DashScope error JSON', () => {
  assert.match(componentSource, /const DAILY_BRIEF_PROMPT = /);
  assert.match(componentSource, /prompt: DAILY_BRIEF_PROMPT/);
  assert.match(componentSource, /function isDailyBriefPrompt\(question\)/);
  assert.match(componentSource, /function buildLocalDailyBriefReply\(businessBrief\)/);
  assert.match(componentSource, /function readAiErrorMessage\(text, status\)/);
  assert.match(componentSource, /readAiErrorMessage\(text, response\.status\)/);
  assert.match(componentSource, /if \(isDailyBriefPrompt\(question\)\) \{/);
  assert.match(componentSource, /content: buildLocalDailyBriefReply\(businessBrief\)/);
  assert.match(componentSource, /throw new Error\(readAiErrorMessage\(text, response\.status\)\)/);
  assert.doesNotMatch(componentSource, /\{ \.\.\.item, content: message \}/);
  assert.match(componentSource, /current\.some\(\(item\) => item\.id === assistantId && !item\.content\)/);
  assert.match(componentSource, /current\.filter\(\(messageItem\) => messageItem\.id !== assistantId\)/);
});

test('offers compact controls for locating the relevant dashboard sections', () => {
  assert.match(componentSource, /onNavigateInsight/);
  assert.match(componentSource, /const INSIGHT_ACTIONS = \[/);
  assert.match(componentSource, /target: 'performance'/);
  assert.match(componentSource, /target: 'channels'/);
  assert.match(componentSource, /target: 'trend'/);
  assert.match(componentSource, /target: 'versions'/);
  assert.match(componentSource, /target: 'compute'/);
  assert.match(componentSource, /className="ai-insight-actions" aria-label="定位看板指标"/);
  assert.match(componentSource, /onNavigateInsight\?\.\(target\)/);
});

test('keeps the mobile AI dialog viewport-fixed while the launcher remains cardless', () => {
  const mobileBlock = componentCss.match(/@media \(max-width:\s*760px\)\s*\{(?<body>[\s\S]*?)\n\}/)?.groups?.body ?? '';

  assert.match(mobileBlock, /\.ai-widget\s*\{[\s\S]*?padding:\s*8px 0;/);
  assert.doesNotMatch(mobileBlock, /\.ai-widget::before\s*\{/);
  assert.match(mobileBlock, /\.ai-card-wrap\s*\{[\s\S]*?position:\s*fixed;[\s\S]*?left:\s*12px;[\s\S]*?right:\s*12px;[\s\S]*?bottom:\s*12px;/);
  assert.match(mobileBlock, /\.ai-insight-actions\s*\{[\s\S]*?grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\);/);
  assert.match(mobileBlock, /\.ai-card \.border-glow-inner\s*\{[\s\S]*?max-height:\s*calc\(100dvh - 24px\);/);
  assert.match(mobileBlock, /\.ai-card-inner\s*\{[\s\S]*?min-height:\s*0;[\s\S]*?height:\s*min\(548px, calc\(100dvh - 24px\)\);[\s\S]*?overflow-y:\s*auto;/);
  assert.match(mobileBlock, /\.ai-message-list\s*\{[\s\S]*?min-height:\s*96px;/);
});

test('delays and throttles readable-text hover bubbles', () => {
  assert.match(componentSource, /const HOVER_CUE_DELAY = 900;/);
  assert.match(componentSource, /const HOVER_BUBBLE_COOLDOWN = 6000;/);
  assert.match(componentSource, /const lastBubbleShownAtRef = useRef\(0\);/);
  assert.match(componentSource, /function showCompanionCue\(cue, \{ openDialog = false, duration = 5600, respectCooldown = false \} = \{\}\)/);
  assert.match(componentSource, /const now = Date\.now\(\);/);
  assert.match(componentSource, /if \(respectCooldown && now - lastBubbleShownAtRef\.current < HOVER_BUBBLE_COOLDOWN\) \{\s*return false;\s*\}/s);
  assert.match(componentSource, /lastBubbleShownAtRef\.current = now;/);
  assert.match(componentSource, /return true;/);
  assert.doesNotMatch(componentSource, /HOVER_INSTANT_CUE_DURATION/);
  assert.doesNotMatch(componentSource, /buildInstantHoverCue\(normalizedText\)/);
  assert.match(componentSource, /showCompanionCueRef\.current\?\.\(\{ text: cue, action: MASCOT_ACTIONS\.talk \}, \{ openDialog: false, duration: HOVER_CUE_DURATION, respectCooldown: true \}\);/);
  assert.match(componentSource, /showCompanionCueRef\.current\?\.\(\{ text: fallbackCue, action: MASCOT_ACTIONS\.think \}, \{ openDialog: false, duration: 3200, respectCooldown: true \}\);/);
});

test('responds to KPI card context with matching speech and motion', () => {
  assert.match(componentSource, /useEffect\(\(\) => \{\s*if \(!companionCue\) return;\s*showCompanionCueRef\.current\?\.\(companionCue, \{ openDialog: false \}\);/s);
  assert.match(componentSource, /setMascotAction\(cue\.action \?\? getSpeechAction\(cue\.text\)\);/);
  assert.match(componentSource, /showCompanionCueRef\.current\?\.\(companionCue, \{ openDialog: false \}\);/);
});

test('plays the full guide motion only when opening the AI dialog from the mascot', () => {
  assert.match(componentSource, /const GUIDE_MOTION_DURATION = 1200;/);
  assert.match(componentSource, /const CLICK_MOTION_DURATION = 900;/);
  assert.match(componentSource, /if \(nextOpen\) \{\s*playMascotAction\(MASCOT_ACTIONS\.guide,\s*GUIDE_MOTION_DURATION,\s*true\);[\s\S]*?openAiDialog\(\);[\s\S]*?return;\s*\}/);
  assert.match(componentSource, /playMascotAction\(MASCOT_ACTIONS\.click,\s*CLICK_MOTION_DURATION,\s*false\);/);
  assert.doesNotMatch(componentSource, /playMascotAction\(MASCOT_ACTIONS\.guide,\s*1000,\s*false\)/);
});

test('keeps the widget action class while relying on real guide frames instead of a fake beam', () => {
  assert.match(componentSource, /className=\{`ai-widget ai-widget--\$\{mascotAction\}/);
  assert.doesNotMatch(componentCss, /\.ai-widget::after\s*\{/);
  assert.doesNotMatch(componentCss, /ai-widget-guide-beam/);
  assert.doesNotMatch(componentCss, /content:\s*['"][^'"]+[A-Za-z\u4e00-\u9fff][^'"]*['"]/);
});

test('keeps temporary guide motion while the opened dialog state settles', () => {
  assert.match(componentSource, /current === MASCOT_ACTIONS\.click \|\| current === MASCOT_ACTIONS\.guide/);
});

test('does not use mascot hover handlers that can interrupt temporary guide motion', () => {
  assert.doesNotMatch(componentSource, /function handleMascotEnter/);
  assert.doesNotMatch(componentSource, /function handleMascotLeave/);
  assert.doesNotMatch(componentSource, /onMouseEnter=/);
  assert.doesNotMatch(componentSource, /onMouseLeave=/);
});

test('locks guide motion against competing mascot action setters until its timer finishes', () => {
  assert.match(componentSource, /const guideLockUntilRef = useRef\(0\);/);
  assert.match(componentSource, /Date\.now\(\) < guideLockUntilRef\.current/);
  assert.match(componentSource, /guideLockUntilRef\.current = Date\.now\(\) \+ duration;/);
  assert.match(componentSource, /guideLockUntilRef\.current = 0;/);
});

test('requests Qwen hover bubble cues from readable page text', () => {
  assert.doesNotMatch(componentSource, /buildInstantHoverCue/);
  assert.match(componentSource, /normalizeHoverCueText/);
  assert.match(componentSource, /shouldRequestHoverCue/);
  assert.match(componentSource, /buildHoverCueCacheKey/);
  assert.match(componentSource, /getHoverCueTextFromElement/);
  assert.match(componentSource, /const HOVER_CUE_DELAY = 900;/);
  assert.match(componentSource, /const hoverCueTimerRef = useRef\(null\);/);
  assert.match(componentSource, /const hoverCueCacheRef = useRef\(new Map\(\)\);/);
  assert.match(componentSource, /const hoverCueActiveKeyRef = useRef\(''\);/);
  assert.match(componentSource, /document\.addEventListener\('pointerover', handleTextPointerOver\);/);
  assert.match(componentSource, /hoverCueActiveKeyRef\.current !== cacheKey/);
  assert.match(componentSource, /authAwareFetch\('\/api\/ai\/hover-cue'/);
  assert.match(componentSource, /showCompanionCueRef\.current\?\.\(\{ text: cue, action: MASCOT_ACTIONS\.talk \}, \{ openDialog: false, duration: HOVER_CUE_DURATION, respectCooldown: true \}\);/);
  assert.match(componentSource, /showCompanionCueRef\.current\?\.\(\{ text: fallbackCue, action: MASCOT_ACTIONS\.think \}, \{ openDialog: false, duration: 3200, respectCooldown: true \}\);/);
  assert.doesNotMatch(hoverCueSource, /export function buildInstantHoverCue/);
  assert.match(hoverCueSource, /export function getHoverCueTextFromElement/);
  assert.match(hoverCueSource, /\.closest\('\.ai-widget'\)/);
});

test('keeps the AI dialog content and behavior intact', () => {
  assert.match(componentSource, /const \[renderCard,\s*setRenderCard\] = useState\(false\);/);
  assert.match(componentSource, /function openAiDialog\(\)\s*\{[^}]*setRenderCard\(true\);[^}]*setOpen\(true\);/s);
  assert.match(componentSource, /function closeAiDialog\(\)\s*\{[^}]*setOpen\(false\);/s);
  assert.match(componentSource, /<section className="ai-card-inner" aria-label="AI 分析对话框">/);
  assert.match(componentSource, /<h2>AI 经营分析<\/h2>/);
  assert.match(componentSource, /<p>通义 Qwen3\.7 Max · 当前页面数据<\/p>/);
  assert.match(componentSource, /经营简报/);
  assert.match(componentSource, /经营报告/);
  assert.match(componentSource, /渠道与版本/);
  assert.match(componentSource, /业绩与积分/);
  assert.match(componentSource, /placeholder="问一下当前经营数据\.\.\."/);
  assert.match(componentSource, /authAwareFetch\('\/api\/ai\/analyze'/);
});

test('uses theme-specific AI dialog card backgrounds', () => {
  const darkBlock = themeBlock('dark');
  const lightBlock = themeBlock('light');

  assert.match(componentSource, /backgroundColor="var\(--ai-card-bg\)"/);
  assert.doesNotMatch(componentSource, /backgroundColor="#120F17"/);
  assert.match(darkBlock, /--ai-card-bg:#0E0F11;/);
  assert.match(lightBlock, /--ai-card-bg:/);
  assert.doesNotMatch(lightBlock, /--ai-card-bg:\s*#120F17;/);
});

test('styles the launcher as a cardless 2D sprite mascot with one speech bubble', () => {
  assert.doesNotMatch(componentSource, /ai-status-copy/);
  assert.match(componentCss, /\.ai-widget\s*\{[^}]*min-height:\s*168px;/s);
  assert.match(componentCss, /\.ai-widget\s*\{[^}]*gap:\s*0;/s);
  assert.match(componentCss, /\.ai-widget\s*\{[^}]*padding:\s*8px 0;/s);
  assert.match(componentCss, /\.ai-widget\s*\{[^}]*border:\s*0;/s);
  assert.match(componentCss, /\.ai-widget\s*\{[^}]*border-radius:\s*0;/s);
  assert.match(componentCss, /\.ai-widget\s*\{[^}]*background:\s*transparent;/s);
  assert.match(componentCss, /\.ai-widget\s*\{[^}]*backdrop-filter:\s*none;/s);
  assert.match(componentCss, /\.ai-widget\s*\{[^}]*box-shadow:\s*none;/s);
  assert.doesNotMatch(componentCss, /\.ai-widget::before\s*\{/);
  assert.match(componentCss, /\.ai-orb\s*\{[^}]*width:\s*116px;/s);
  assert.match(componentCss, /\.ai-orb\s*\{[^}]*height:\s*152px;/s);
  assert.match(componentCss, /\.ai-orb\s*\{[^}]*background:\s*transparent;/s);
  assert.match(componentCss, /\.ai-orb \.mascot-sprite-stage\s*\{[^}]*--mascot-visible-width:\s*96px;/s);
  assert.match(componentCss, /\.ai-orb \.mascot-sprite-stage\s*\{[^}]*--mascot-visible-height:\s*128\.58px;/s);
  assert.match(componentCss, /\.ai-orb \.mascot-sprite-stage\s*\{[^}]*--mascot-stage-guard:\s*10px;/s);
  assert.match(componentCss, /\.ai-orb--guide \.mascot-sprite-stage\s*\{[^}]*drop-shadow\(/s);
  assert.doesNotMatch(componentCss, /\.ai-orb \.mascot-sprite-stage\[data-action="idle"\]/);
  assert.doesNotMatch(componentCss, /\.ai-status-copy\s*\{/);
  assert.match(componentCss, /\.ai-orb--wave \.mascot-sprite-stage\s*\{[^}]*filter:\s*drop-shadow\(/s);
  assert.match(componentCss, /\.ai-orb--think \.mascot-sprite-stage,[\s\S]*?\.ai-orb--talk \.mascot-sprite-stage,[\s\S]*?\.ai-orb--click \.mascot-sprite-stage\s*\{[^}]*drop-shadow\(/s);
  assert.doesNotMatch(componentCss, /brightness\(\.92\)|saturate\(\.82\)/);
  assert.match(componentCss, /\.ai-bubble\s*\{/);
  assert.match(componentCss, /\.ai-bubble\s*\{[^}]*bottom:\s*152px;/s);
  assert.match(componentCss, /\.ai-bubble\s*\{[^}]*left:\s*50%;/s);
  assert.match(componentCss, /\.ai-bubble\s*\{[^}]*width:\s*min\(186px, calc\(100vw - 32px\)\);/s);
  assert.match(componentCss, /\.ai-bubble\s*\{[^}]*opacity:\s*0;/s);
  assert.match(componentCss, /\.ai-bubble\s*\{[^}]*transform:\s*translateX\(-50%\) translateY\(10px\) scale\(\.96\);/s);
  assert.match(componentCss, /\.ai-bubble\s*\{[^}]*transition:\s*opacity \.42s cubic-bezier\(\.2, \.82, \.2, 1\),\s*transform \.42s cubic-bezier\(\.2, \.82, \.2, 1\),\s*filter \.42s ease;/s);
  assert.match(componentCss, /\.ai-bubble--visible\s*\{[^}]*opacity:\s*1;[^}]*transform:\s*translateX\(-50%\) translateY\(0\) scale\(1\);/s);
  assert.match(componentCss, /\.ai-bubble::after\s*\{[^}]*left:\s*50%;/s);
  assert.doesNotMatch(componentCss, /\.ai-bubble-name/);
  assert.match(componentCss, /\.ai-card-wrap\s*\{[^}]*z-index:\s*1000;/s);
  assert.match(componentCss, /\.ai-widget--speaking \.ai-bubble\.ai-bubble--visible/);
  assert.match(componentCss, /@media \(max-width:\s*760px\)\s*\{[\s\S]*?\.ai-orb\s*\{[^}]*width:\s*122px;[\s\S]*?height:\s*158px;/);
  assert.match(componentCss, /@media \(max-width:\s*760px\)\s*\{[\s\S]*?\.ai-orb \.mascot-sprite-stage\s*\{[^}]*--mascot-visible-width:\s*100px;[\s\S]*?--mascot-visible-height:\s*133\.93px;/);
  assert.match(componentCss, /@media \(max-width:\s*760px\)\s*\{[\s\S]*?\.ai-bubble\s*\{[^}]*bottom:\s*168px;/);
  assert.doesNotMatch(componentCss, /mascot-3d-stage|canvas/);
});

test('uses GSAP to pop open and close the AI dialog before unmounting', () => {
  assert.match(componentSource, /import gsap from 'gsap';/);
  assert.match(componentSource, /const widgetRef = useRef\(null\);/);
  assert.match(componentSource, /const cardWrapRef = useRef\(null\);/);
  assert.match(componentSource, /gsap\.context/);
  assert.match(componentSource, /gsap\.timeline/);
  assert.match(componentSource, /elastic\.out/);
  assert.match(componentSource, /autoAlpha:\s*0,\s*scale:\s*0\.22/s);
  assert.match(componentSource, /onComplete:\s*\(\)\s*=>\s*\{[^}]*setRenderCard\(false\);/s);
  assert.match(componentSource, /prefers-reduced-motion: reduce/);
  assert.match(componentSource, /ref=\{cardWrapRef\}/);
  assert.match(componentSource, /\{renderCard && \(/);
  assert.match(componentCss, /\.ai-card-wrap\s*\{[^}]*transform-origin:\s*left bottom;/s);
  assert.match(componentCss, /\.ai-card-wrap\s*\{[^}]*will-change:\s*transform,\s*opacity;/s);
});
