import { useEffect, useEffectEvent, useRef } from 'react';

// Taps and intentional handle drags belong to Konva. Once a gesture becomes
// navigation, keep it until every finger lifts, including a two-to-one pan.
export function useCanvasTouch(stageRef, minScale, maxScale, onView, onNavigate) {
  const navigating = useRef(false);
  const renderView = useEffectEvent(onView);
  const beginNavigation = useEffectEvent(() => onNavigate?.());
  useEffect(() => {
    const stage = stageRef.current;
    const surface = stage.content;
    let base;
    let dragTarget;
    let originalPosition;
    function fingers(event) {
      const rect = surface.getBoundingClientRect();
      const contacts = Array.from(event.touches).filter(t => surface.contains(t.target));
      return contacts.slice(0, 2).map(t => ({
        x: (t.clientX - rect.left) * stage.width() / rect.width,
        y: (t.clientY - rect.top) * stage.height() / rect.height,
        id: t.identifier,
      }));
    }
    function measure(points) {
      const [a, b] = points;
      return {
        x: b ? (a.x + b.x) / 2 : a.x,
        y: b ? (a.y + b.y) / 2 : a.y,
        span: b ? Math.hypot(a.x - b.x, a.y - b.y) : 0,
      };
    }
    function rebase(points) {
      base = {
        ...measure(points),
        origin: stage.position(),
        scale: stage.scaleX(),
        ids: points.map(p => p.id).join(','),
      };
    }
    function takeOver() {
      if (navigating.current) return;
      navigating.current = true;
      if (dragTarget) {
        dragTarget.stopDrag();
        if (dragTarget !== stage) dragTarget.position(originalPosition);
      }
      beginNavigation();
    }
    function consume(event) {
      if (event.cancelable) event.preventDefault();
      event.stopImmediatePropagation();
    }
    function start(event) {
      const points = fingers(event);
      if (!points.length) return;
      if (!base) {
        dragTarget = stage.getIntersection(points[0]);
        while (dragTarget && !dragTarget.draggable()) dragTarget = dragTarget.getParent();
        dragTarget ??= stage.draggable() ? stage : null;
        originalPosition = dragTarget?.position();
      }
      if (points.length > 1 || navigating.current) {
        takeOver();
        consume(event);
      }
      rebase(points);
    }
    function move(event) {
      const points = fingers(event);
      if (!base || !points.length) return;
      const current = measure(points);
      if (!navigating.current && points.length === 1) {
        if (Math.hypot(current.x - base.x, current.y - base.y) < 8) {
          consume(event);
          return;
        }
        if (dragTarget?.getAttr('touchEditable')) return;
      }
      takeOver();
      consume(event);
      if (base.ids !== points.map(p => p.id).join(',')) {
        rebase(points);
        return;
      }
      const ratio = base.span > 0 ? current.span / base.span : 1;
      const scale = Math.max(minScale, Math.min(maxScale, base.scale * ratio));
      const position = {
        x: current.x - (base.x - base.origin.x) * scale / base.scale,
        y: current.y - (base.y - base.origin.y) * scale / base.scale,
      };
      stage.scale({ x: scale, y: scale });
      stage.position(position);
      renderView(scale, position);
    }
    function end(event) {
      if (!base) return;
      if (event.type === 'touchcancel') takeOver();
      // Konva emits tap from touchend. Suppress the browser's follow-up mouse click.
      if (event.cancelable) event.preventDefault();
      if (navigating.current) consume(event);
      const points = fingers(event);
      if (points.length) rebase(points);
      else {
        base = null;
        dragTarget = null;
        navigating.current = false;
      }
    }
    const handlers = { touchstart: start, touchmove: move, touchend: end, touchcancel: end };
    for (const [type, handler] of Object.entries(handlers)) {
      surface.addEventListener(type, handler, { capture: true, passive: false });
    }
    return () => {
      for (const [type, handler] of Object.entries(handlers)) surface.removeEventListener(type, handler, true);
      navigating.current = false;
    };
  }, [stageRef, minScale, maxScale]);
  return navigating;
}
