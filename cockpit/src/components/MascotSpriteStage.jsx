import { useEffect, useMemo, useRef, useState } from 'react';

import {
  MASCOT_ACTION_SHEETS,
  getMascotAnimation,
  getMascotIdleVariant,
  getMascotSheet,
} from '../lib/mascotAnimationManifest.js';
import { MASCOT_ACTIONS } from '../lib/mascotCompanion';
import {
  getMascotReducedMotionFrame,
  resolveMascotTimeline,
} from '../lib/mascotMotionTimeline.js';
import Live2DMascotStage from './Live2DMascotStage';
import './MascotSpriteStage.css';

const DEFAULT_LABEL = '福小客 AI 经营助手';
const IDLE_LOOPS_BEFORE_VARIANT = 1;
const preloadedMascotSheets = new Set();

function preloadMascotActionSheets() {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return;

  Object.values(MASCOT_ACTION_SHEETS).forEach((sheet) => {
    if (preloadedMascotSheets.has(sheet.src)) return;
    preloadedMascotSheets.add(sheet.src);

    const image = new Image();
    image.decoding = 'async';
    image.src = sheet.src;
  });
}

function getFramePosition(currentFrame, sheet) {
  return {
    x: Math.floor(currentFrame % sheet.columns),
    y: Math.floor(currentFrame / sheet.columns),
  };
}

function getBackgroundPercent(index, total) {
  if (total <= 1) return '0%';
  return `${(index / (total - 1)) * 100}%`;
}

function getSheetStyle(sheet, framePosition) {
  return {
    '--mascot-sheet-url': `url("${sheet.src}")`,
    '--mascot-sheet-columns': sheet.columns,
    '--mascot-sheet-width': `${sheet.columns * 100}%`,
    '--mascot-bg-x': getBackgroundPercent(framePosition.x, sheet.columns),
    '--mascot-bg-y': getBackgroundPercent(framePosition.y, sheet.rows),
    '--mascot-frame-width': `${sheet.frameWidth}px`,
    '--mascot-frame-height': `${sheet.frameHeight}px`,
  };
}

export default function MascotSpriteStage({
  action = MASCOT_ACTIONS.idle,
  analysisActive = false,
  label = DEFAULT_LABEL,
}) {
  const [frameCursor, setFrameCursor] = useState(0);
  const [idleVariantIndex, setIdleVariantIndex] = useState(0);
  const [live2dStatus, setLive2dStatus] = useState('checking');
  const animationFrameRef = useRef(0);
  const idleLoopCountRef = useRef(0);
  const lastLoopRef = useRef(0);
  const idleVariant = getMascotIdleVariant(idleVariantIndex);
  const animation = useMemo(
    () => getMascotAnimation(action, { idleVariant: idleVariant.key }),
    [action, idleVariant.key],
  );
  const sheet = getMascotSheet(animation.sheetKey);
  const currentFrame = animation.timeline[frameCursor]?.frame ?? animation.timeline[0]?.frame ?? 0;
  const framePosition = getFramePosition(currentFrame, sheet);
  const stageStyle = getSheetStyle(sheet, framePosition);
  const spriteFallbackActive = live2dStatus === 'fallback';

  useEffect(() => {
    preloadMascotActionSheets();
  }, []);

  useEffect(() => {
    setFrameCursor(0);
    lastLoopRef.current = 0;
    if (animation.key !== MASCOT_ACTIONS.idle) {
      idleLoopCountRef.current = 0;
    }
  }, [animation.key, animation.sheetKey, animation.idleVariant]);

  useEffect(() => {
    if (typeof window === 'undefined' || animation.timeline.length <= 1) return undefined;
    if (!spriteFallbackActive) {
      setFrameCursor(0);
      return undefined;
    }
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) {
      const reducedFrame = getMascotReducedMotionFrame(animation);
      const reducedCursor = animation.timeline.findIndex((entry) => entry.frame === reducedFrame);
      setFrameCursor(reducedCursor < 0 ? 0 : reducedCursor);
      return undefined;
    }

    const startedAt = performance.now();

    function tick(now) {
      const elapsed = now - startedAt;
      const motion = resolveMascotTimeline(animation, elapsed);
      setFrameCursor(motion.cursor);

      if (animation.loop && motion.loopCount > lastLoopRef.current) {
        lastLoopRef.current = motion.loopCount;
        if (animation.key === MASCOT_ACTIONS.idle) {
          idleLoopCountRef.current += 1;
          if (idleLoopCountRef.current >= IDLE_LOOPS_BEFORE_VARIANT) {
            idleLoopCountRef.current = 0;
            setIdleVariantIndex((index) => index + 1);
          }
        }
      }

      if (motion.finished) return;
      animationFrameRef.current = requestAnimationFrame(tick);
    }

    animationFrameRef.current = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(animationFrameRef.current);
    };
  }, [animation, spriteFallbackActive]);

  return (
    <span
      className={[
        'mascot-sprite-stage',
        `mascot-sprite-stage--${animation.intensity}`,
        live2dStatus === 'checking' || live2dStatus === 'loading' ? 'mascot-sprite-stage--model-pending' : '',
        live2dStatus === 'ready' ? 'mascot-sprite-stage--live2d-ready' : '',
        analysisActive ? 'mascot-sprite-stage--active' : '',
      ].filter(Boolean).join(' ')}
      role="img"
      aria-label={label}
      data-action={animation.key}
      data-idle-variant={animation.idleVariant ?? ''}
      data-live2d-state={live2dStatus}
      style={stageStyle}
    >
      <span className="mascot-sprite-stage__sheet" aria-hidden="true" />
      <Live2DMascotStage
        action={animation.key}
        label={label}
        onLoadStateChange={setLive2dStatus}
      />
    </span>
  );
}
