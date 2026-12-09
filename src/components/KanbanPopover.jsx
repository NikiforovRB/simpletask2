import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { TASK_COLORS } from '../constants';
import './KanbanView.css';

/**
 * A little panel drawn at the end of the page and placed under `anchor` by
 * hand. Inside the board it would be covered by the scrolling card lists and
 * by the drop targets that come after a column header, so nothing that has to
 * be clicked is left in the flow of the board.
 */
export function Popover({ anchor, onClose, className = '', align = 'right', children }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const box = ref.current;
    const at = anchor?.current;
    if (!box || !at) return undefined;
    const vv = window.visualViewport;
    const place = () => {
      const a = at.getBoundingClientRect();
      // The part of the page that can be seen: with the keyboard of a phone
      // out, less than the window, and not always from its top.
      const viewTop = vv ? vv.offsetTop : 0;
      const viewBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
      // Taller than that, it scrolls inside rather than off the screen.
      const room = viewBottom - viewTop - 16;
      const tooTall = box.scrollHeight > room;
      box.style.maxHeight = tooTall ? `${room}px` : '';
      box.style.overflowY = tooTall ? 'auto' : '';
      const { offsetWidth: w, offsetHeight: h } = box;
      const wanted = align === 'left' ? a.left : a.right - w;
      box.style.left = `${Math.max(8, Math.min(wanted, window.innerWidth - w - 8))}px`;
      const lowest = Math.max(viewTop + 8, viewBottom - h - 8);
      let top = lowest;
      const focused = document.activeElement;
      const typing = vv && vv.height < window.innerHeight - 120 && box.contains(focused)
        && (focused.tagName === 'TEXTAREA' || focused.tagName === 'INPUT');
      // Typed into on a phone, it sits right over the keyboard: the browser
      // scrolls the page to bring the field into view, and a popover keeping
      // to its button would be carried off the screen along with it.
      if (!typing) {
        // Under the button, else over it, else as low as it can go and still be whole.
        const below = a.bottom + 6;
        const above = a.top - h - 6;
        if (below >= viewTop + 8 && below + h <= viewBottom - 8) top = below;
        else if (above >= viewTop + 8 && above + h <= viewBottom - 8) top = above;
      }
      box.style.top = `${top}px`;
      box.style.visibility = 'visible';
    };
    place();
    // What is inside can grow on its own — a calendar opened in a picker —
    // without the popover rendering again.
    const grown = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : null;
    grown?.observe(box);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    vv?.addEventListener('resize', place);
    vv?.addEventListener('scroll', place);
    box.addEventListener('focusin', place);
    return () => {
      grown?.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      vv?.removeEventListener('resize', place);
      vv?.removeEventListener('scroll', place);
      box.removeEventListener('focusin', place);
    };
  });

  useEffect(() => {
    const onDown = (e) => {
      // A press on the button that opened it is left to the button, which
      // closes the popover by toggling.
      if (ref.current?.contains(e.target) || anchor?.current?.contains(e.target)) return;
      onClose?.();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose, anchor]);

  return createPortal(
    <div className={`kanban-pop ${className}`} ref={ref} onPointerDown={(e) => e.stopPropagation()}>
      {children}
    </div>,
    document.body,
  );
}

/** The 13 task colours, offered for a column strip, a card outline or a title. */
export function ColorPalette({ anchor, value, onPick, allowNone = false, noneLabel = 'Без цвета', align = 'right', onClose }) {
  return (
    <Popover anchor={anchor} onClose={onClose} className="kanban-palette" align={align}>
      {allowNone && (
        <button
          type="button"
          className={`kanban-palette__none ${!value ? 'kanban-palette__none--active' : ''}`}
          onClick={() => onPick(null)}
        >
          {noneLabel}
        </button>
      )}
      <div className="kanban-palette__grid">
        {TASK_COLORS.map((c) => {
          const active = (value || '').toLowerCase() === c.toLowerCase();
          return (
            <span
              key={c}
              className={`kanban-palette__wrap ${active ? 'kanban-palette__wrap--active' : ''}`}
              style={{ '--swatch-color': c }}
            >
              <button
                type="button"
                className="kanban-palette__swatch"
                style={{ background: c }}
                onClick={() => onPick(c)}
                aria-label={c}
              />
            </span>
          );
        })}
      </div>
    </Popover>
  );
}
