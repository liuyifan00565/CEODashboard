import { useEffect, useRef } from 'react';
import './GlassCursor.css';

const EDGE_FADE_DISTANCE = 144;
const EDGE_HIDE_DISTANCE = 16;
const HALO_RADIUS = 88;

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
    let nextPointer = null;

    const hideHalo = () => {
      if (animationFrameId) {
        window.cancelAnimationFrame(animationFrameId);
        animationFrameId = 0;
      }
      nextPointer = null;
      halo.classList.remove('is-active');
    };

    const renderHalo = () => {
      animationFrameId = 0;
      if (!nextPointer) return;

      const { x, y } = nextPointer;
      const edgeDistance = Math.max(
        0,
        Math.min(x, y, window.innerWidth - x, window.innerHeight - y),
      );
      const edgeOpacity = Math.max(
        0,
        Math.min(1, (edgeDistance - EDGE_HIDE_DISTANCE) / EDGE_FADE_DISTANCE),
      );
      const { classList, style } = halo;
      style.left = `${x - HALO_RADIUS}px`;
      style.top = `${y - HALO_RADIUS}px`;
      style.setProperty('--glass-cursor-edge-opacity', edgeOpacity.toFixed(3));
      classList.add('is-active');
    };

    const handlePointerMove = (event) => {
      if (!canShowHalo()) {
        hideHalo();
        return;
      }

      nextPointer = { x: event.clientX, y: event.clientY };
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
