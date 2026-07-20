import { useEffect, useRef } from 'react';
import './GlassCursor.css';

const EDGE_FADE_DISTANCE = 144;
const EDGE_HIDE_DISTANCE = 16;
const FOLLOW_EASE = 0.12;
const POSITION_EPSILON = 0.1;

export default function GlassCursor() {
  const haloRef = useRef(null);

  useEffect(() => {
    const halo = haloRef.current;
    if (!halo) return undefined;

    const finePointerQuery =
      typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: fine)') : null;
    const reducedMotionQuery =
      typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

    const canShowHalo = () =>
      finePointerQuery?.matches !== false && reducedMotionQuery?.matches !== true;

    let animationFrameId = 0;
    let targetPointer = null;
    let renderedPointer = null;

    const hideHalo = () => {
      if (animationFrameId) {
        window.cancelAnimationFrame(animationFrameId);
        animationFrameId = 0;
      }
      targetPointer = null;
      renderedPointer = null;
      halo.classList.remove('is-active');
    };

    const renderHalo = () => {
      animationFrameId = 0;
      if (!targetPointer) return;

      if (!renderedPointer) {
        renderedPointer = { ...targetPointer };
      } else {
        renderedPointer.x += (targetPointer.x - renderedPointer.x) * FOLLOW_EASE;
        renderedPointer.y += (targetPointer.y - renderedPointer.y) * FOLLOW_EASE;
      }

      const { x, y } = renderedPointer;
      const edgeDistance = Math.max(
        0,
        Math.min(x, y, window.innerWidth - x, window.innerHeight - y),
      );
      const edgeOpacity = Math.max(
        0,
        Math.min(1, (edgeDistance - EDGE_HIDE_DISTANCE) / EDGE_FADE_DISTANCE),
      );
      const { classList, style } = halo;
      style.setProperty('--mouse-x', `${x.toFixed(2)}px`);
      style.setProperty('--mouse-y', `${y.toFixed(2)}px`);
      style.setProperty('--glass-cursor-edge-opacity', edgeOpacity.toFixed(3));
      classList.add('is-active');

      if (
        Math.abs(targetPointer.x - x) > POSITION_EPSILON ||
        Math.abs(targetPointer.y - y) > POSITION_EPSILON
      ) {
        animationFrameId = window.requestAnimationFrame(renderHalo);
      }
    };

    const handlePointerMove = (event) => {
      if (!canShowHalo()) {
        hideHalo();
        return;
      }

      targetPointer = { x: event.clientX, y: event.clientY };
      if (!animationFrameId) {
        animationFrameId = window.requestAnimationFrame(renderHalo);
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('blur', hideHalo);
    document.addEventListener('visibilitychange', hideHalo);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('blur', hideHalo);
      document.removeEventListener('visibilitychange', hideHalo);
      if (animationFrameId) window.cancelAnimationFrame(animationFrameId);
    };
  }, []);

  return <div ref={haloRef} className="glass-cursor-halo" aria-hidden="true" />;
}
