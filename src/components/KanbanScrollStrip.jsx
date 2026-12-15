import { useEffect, useRef, useState } from 'react';
import { watchBox } from '../hooks/useOverflowX';

// Shorter than this the thumb would be hard to catch with a finger.
const MIN_THUMB = 36;

/**
 * A strip to scroll `targetRef` sideways by, for a touch screen: the thumb is
 * dragged with a finger, and a tap on the track brings the thumb under it.
 */
export function KanbanScrollStrip({ targetRef }) {
  const trackRef = useRef(null);
  const grab = useRef(null); // { left, offset }
  const [box, setBox] = useState({ left: 0, width: 0, view: 0, track: 0 });
  const [held, setHeld] = useState(false);

  useEffect(() => {
    const el = targetRef.current;
    const track = trackRef.current;
    if (!el || !track) return undefined;
    const measure = () => setBox((prev) => {
      const next = { left: el.scrollLeft, width: el.scrollWidth, view: el.clientWidth, track: track.clientWidth };
      return Object.keys(next).every((k) => next[k] === prev[k]) ? prev : next;
    });
    const stop = watchBox(el, measure);
    const trackSize = new ResizeObserver(measure);
    trackSize.observe(track);
    el.addEventListener('scroll', measure, { passive: true });
    return () => {
      stop();
      trackSize.disconnect();
      el.removeEventListener('scroll', measure);
    };
  }, [targetRef]);

  const span = Math.max(0, box.width - box.view);
  const thumb = box.width > 0 ? Math.min(box.track, Math.max(MIN_THUMB, (box.track * box.view) / box.width)) : 0;
  const room = Math.max(0, box.track - thumb);
  const at = span > 0 ? (box.left / span) * room : 0;

  const scrollTo = (x) => {
    const el = targetRef.current;
    if (!el || room <= 0) return;
    el.scrollLeft = (Math.min(room, Math.max(0, x)) / room) * span;
  };

  const down = (e) => {
    const left = trackRef.current.getBoundingClientRect().left;
    const x = e.clientX - left;
    const onThumb = x >= at && x <= at + thumb;
    grab.current = { left, offset: onThumb ? x - at : thumb / 2 };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setHeld(true);
    if (!onThumb) scrollTo(x - thumb / 2);
  };

  const move = (e) => {
    const g = grab.current;
    if (g) scrollTo(e.clientX - g.left - g.offset);
  };

  const up = () => {
    grab.current = null;
    setHeld(false);
  };

  return (
    <div
      className={`kanban-strip ${held ? 'kanban-strip--held' : ''}`}
      role="scrollbar"
      aria-orientation="horizontal"
      aria-label="Листать доску"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={span > 0 ? Math.round((box.left / span) * 100) : 0}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      <div className="kanban-strip__track" ref={trackRef}>
        <div className="kanban-strip__thumb" style={{ width: `${thumb}px`, transform: `translate(${at}px, -50%)` }} />
      </div>
    </div>
  );
}
