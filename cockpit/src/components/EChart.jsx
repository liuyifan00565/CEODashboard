/*
 Update time: 2026-07-15 17:02 CST
 Update content: Switched the chart wrapper to the shared modular ECharts runtime.
*/
import { useEffect, useRef } from 'react';
import echarts from '../lib/echarts';

export default function EChart({ option, style, className, onEvents = null, onBlankClick = null }) {
  const ref = useRef(null);
  const chartRef = useRef(null);

  useEffect(() => {
    if (!ref.current) return;
    chartRef.current = echarts.init(ref.current, null, { renderer: 'canvas' });

    let rafId = 0;
    let lastWidth = -1;
    let lastHeight = -1;

    const measureAndResize = () => {
      rafId = 0;
      const el = ref.current;
      if (!el) return;
      const { clientWidth, clientHeight } = el;
      // Size didn't actually change since the last resize — stop here. Without this guard,
      // a container with a circular auto-height dependency on the chart's own render would
      // keep re-triggering ResizeObserver forever and pin the tab's CPU.
      if (clientWidth === lastWidth && clientHeight === lastHeight) return;
      lastWidth = clientWidth;
      lastHeight = clientHeight;
      chartRef.current?.resize();
    };

    const onResize = () => {
      if (rafId) return; // already scheduled this frame, coalesce bursts
      rafId = requestAnimationFrame(measureAndResize);
    };

    const observer = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(onResize)
      : null;

    window.addEventListener('resize', onResize);
    observer?.observe(ref.current);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      observer?.disconnect();
      chartRef.current?.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    chartRef.current?.setOption(option, true);
  }, [option]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !onEvents) return undefined;

    const entries = Object.entries(onEvents).filter(([, handler]) => typeof handler === 'function');
    entries.forEach(([eventName, handler]) => chart.on(eventName, handler));

    return () => {
      entries.forEach(([eventName, handler]) => chart.off(eventName, handler));
    };
  }, [onEvents]);

  useEffect(() => {
    const zr = chartRef.current?.getZr();
    if (!zr || typeof onBlankClick !== 'function') return undefined;

    const handleBlankClick = (event) => {
      if (event.target) return;
      event.event?.stopPropagation?.();
      onBlankClick(event);
    };

    zr.on('click', handleBlankClick);
    return () => zr.off('click', handleBlankClick);
  }, [onBlankClick]);

  return <div ref={ref} className={className} style={{ width: '100%', height: 260, ...style }} />;
}
