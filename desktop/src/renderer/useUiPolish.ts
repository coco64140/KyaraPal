import { useEffect, useLayoutEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Escape dismissal, Tab focus trapping, and focus restoration for accessible modal dialogs. */
export function useDialogA11y<T extends HTMLElement = HTMLDivElement>(onClose: () => void, active = true) {
  const containerRef = useRef<T>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!active) return;
    const prevFocused = document.activeElement as HTMLElement | null;
    const el = containerRef.current as HTMLElement | null;
    if (el && !el.contains(document.activeElement)) {
      el.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)?.focus();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab' || !containerRef.current) return;
      const items = Array.from(
        (containerRef.current as HTMLElement).querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      );
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      prevFocused?.focus?.();
    };
  }, [active]);

  return containerRef;
}

/** Measures active tab and updates CSS vars (--ind-x, --ind-w, --ind-opacity) for the GPU vernier bar. */
export function useSlidingTabIndicator<T extends string>(activeKey: T) {
  const navRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const update = () => {
      const btn = nav.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      if (!btn) {
        nav.style.setProperty('--ind-opacity', '0');
        return;
      }
      nav.style.setProperty('--ind-x', `${btn.offsetLeft}px`);
      nav.style.setProperty('--ind-w', `${btn.offsetWidth}`);
      nav.style.setProperty('--ind-opacity', '1');
    };
    update();
    const obs = new ResizeObserver(update);
    obs.observe(nav);
    return () => obs.disconnect();
  }, [activeKey]);

  return navRef;
}
