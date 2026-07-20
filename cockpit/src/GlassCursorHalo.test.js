import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const appSource = readFileSync(new URL('./App.jsx', import.meta.url), 'utf8');
const mainSource = readFileSync(new URL('./main.jsx', import.meta.url), 'utf8');
const cursorSource = readFileSync(new URL('./components/GlassCursor.jsx', import.meta.url), 'utf8');
const cursorCss = readFileSync(new URL('./components/GlassCursor.css', import.meta.url), 'utf8');

test('mounts one local cursor light beside the dashboard', () => {
  assert.doesNotMatch(appSource, /GlassCursor/);
  assert.match(mainSource, /import GlassCursor from '\.\/components\/GlassCursor';?/);
  assert.match(mainSource, /<GlassCursor\s*\/>/);
});

test('tracks the native pointer with a passive non-interactive halo', () => {
  assert.match(cursorSource, /import \{ useEffect, useRef \} from 'react';/);
  assert.match(cursorSource, /import '\.\/GlassCursor\.css';/);
  assert.match(cursorSource, /const haloRef = useRef\(null\);/);
  assert.match(cursorSource, /window\.requestAnimationFrame\(renderHalo\)/);
  assert.match(cursorSource, /window\.cancelAnimationFrame\(animationFrameId\)/);
  assert.match(cursorSource, /window\.addEventListener\('pointermove', handlePointerMove, \{ passive: true \}\);/);
  assert.match(cursorSource, /const EDGE_FADE_DISTANCE = 144;/);
  assert.match(cursorSource, /const FOLLOW_EASE = 0\.12;/);
  assert.match(cursorSource, /const POSITION_EPSILON = 0\.1;/);
  assert.match(cursorSource, /renderedPointer\.x \+= \(targetPointer\.x - renderedPointer\.x\) \* FOLLOW_EASE;/);
  assert.match(cursorSource, /renderedPointer\.y \+= \(targetPointer\.y - renderedPointer\.y\) \* FOLLOW_EASE;/);
  assert.match(cursorSource, /style\.setProperty\('--mouse-x', `\$\{x\.toFixed\(2\)\}px`\);/);
  assert.match(cursorSource, /style\.setProperty\('--mouse-y', `\$\{y\.toFixed\(2\)\}px`\);/);
  assert.match(cursorSource, /Math\.min\(x, y, window\.innerWidth - x, window\.innerHeight - y\)/);
  assert.match(cursorSource, /const EDGE_HIDE_DISTANCE = 16;/);
  assert.match(cursorSource, /\(edgeDistance - EDGE_HIDE_DISTANCE\) \/ EDGE_FADE_DISTANCE/);
  assert.match(cursorSource, /style\.setProperty\('--glass-cursor-edge-opacity', edgeOpacity\.toFixed\(3\)\);/);
  assert.match(cursorSource, /classList\.add\('is-active'\);/);
  assert.match(cursorSource, /window\.removeEventListener\('pointermove', handlePointerMove\);/);
  assert.match(cursorSource, /<div ref=\{haloRef\} className="glass-cursor-halo" aria-hidden="true" \/>/);
  assert.doesNotMatch(cursorSource, /<Canvas/);
  assert.doesNotMatch(cursorSource, /cursor:\s*'none'|cursor\s*=\s*['"]none/);
});

test('uses one soft silver-violet light plane without dark theme shadows', () => {
  assert.match(cursorCss, /\.glass-cursor-halo\s*\{/);
  assert.match(cursorCss, /position:\s*fixed;/);
  assert.match(cursorCss, /inset:\s*0;/);
  assert.match(cursorCss, /pointer-events:\s*none;/);
  assert.match(cursorCss, /z-index:\s*30;/);
  assert.match(cursorCss, /circle 180px at var\(--mouse-x\) var\(--mouse-y\)/);
  assert.match(cursorCss, /rgba\(255,255,255,\.75\) 0%/);
  assert.match(cursorCss, /rgba\(142,134,255,\.07\) 38%/);
  assert.match(cursorCss, /transparent 72%/);
  assert.match(cursorCss, /\.glass-cursor-halo\.is-active\s*\{[\s\S]*?opacity:\s*var\(--glass-cursor-edge-opacity\);/);
  assert.match(cursorCss, /@media \(pointer:\s*coarse\), \(prefers-reduced-motion:\s*reduce\)/);
  assert.match(cursorCss, /display:\s*none;/);

  assert.doesNotMatch(cursorCss, /rgba\(0,0,0/);
  assert.doesNotMatch(cursorCss, /filter:\s*blur/);
  assert.doesNotMatch(cursorCss, /will-change|translate3d|backface-visibility|contain:/);
  assert.doesNotMatch(cursorCss, /glass-cursor-fixed/);
  assert.doesNotMatch(cursorCss, /box-shadow|saturate\(/);
  assert.doesNotMatch(cursorCss, /z-index:\s*2147483647/);
  assert.doesNotMatch(cursorCss, /cursor:\s*none/);
});
