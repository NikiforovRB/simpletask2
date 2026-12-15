import { useEffect, useState } from 'react';

/**
 * Calls `onChange` whenever the box of `el` or of any of its children changes,
 * children coming and going included: that is when its scroll width can move.
 */
export function watchBox(el, onChange) {
  const sizes = new ResizeObserver(onChange);
  const observe = () => {
    sizes.disconnect();
    sizes.observe(el);
    [...el.children].forEach((child) => sizes.observe(child));
  };
  observe();
  const children = new MutationObserver(observe);
  children.observe(el, { childList: true });
  return () => {
    sizes.disconnect();
    children.disconnect();
  };
}

/** Whether the content of `ref` is wider than it is, while `enabled`. */
export function useOverflowX(ref, enabled) {
  const [overflow, setOverflow] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return undefined;
    return watchBox(el, () => setOverflow(el.scrollWidth > el.clientWidth + 1));
  }, [ref, enabled]);
  return enabled && overflow;
}
