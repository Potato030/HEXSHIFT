import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import './Tooltip.css';

function trigger(target: EventTarget | null) {
  return target instanceof Element ? target.closest<HTMLElement>('[data-tooltip]') : null;
}

function readTip(anchor: HTMLElement) {
  const { tooltip: text, tooltipRange: range, tooltipWarning: warning } = anchor.dataset;
  return text ? { anchor, text, range, warning } : null;
}

function positionTip(el: HTMLElement, anchor: HTMLElement) {
  const box = anchor.getBoundingClientRect();
  const edge = 10, gap = 9;
  // The Windows caption buttons occupy the padded end of the custom title bar.
  const titlebar = anchor.closest('.titlebar');
  const reserved = titlebar ? parseFloat(getComputedStyle(titlebar).paddingRight) : 0;
  const right = innerWidth - reserved - edge - box.right - gap;
  const left = box.left - edge - gap;
  el.style.maxWidth = '';
  const onRight = right >= el.offsetWidth || right >= left;
  const room = onRight ? right : left;
  if (room < el.offsetWidth) el.style.maxWidth = Math.max(100, Math.floor(room)) + 'px';
  const x = onRight ? box.right + gap : box.left - gap - el.offsetWidth;
  const center = box.top + box.height / 2;
  const top = Math.max(edge, Math.min(center - el.offsetHeight / 2, innerHeight - el.offsetHeight - edge));
  el.style.left = Math.round(Math.max(edge, Math.min(x, innerWidth - edge - el.offsetWidth))) + 'px';
  el.style.top = Math.round(top) + 'px';
  el.style.setProperty('--tip-y', Math.max(13, Math.min(center - top, el.offsetHeight - 13)) + 'px');
  el.dataset.side = onRight ? 'right' : 'left';
}

// Use one overlay outside the scrolling lists. Nested icons and disabled buttons
// receive the same pointer handling without a listener on every row.
export function Tooltip() {
  const id = useId();
  const bubble = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<ReturnType<typeof readTip>>(null);
  useEffect(() => {
    let timer: number | undefined;
    let current: HTMLElement | null = null;
    let keyboard = true;
    function hide() {
      window.clearTimeout(timer);
      current = null;
      setTip(null);
    }
    function show(node: HTMLElement | null, delay: number) {
      hide();
      if (!node?.dataset.tooltip || node.getAttribute('aria-expanded') === 'true') return;
      if (node.hasAttribute('data-tooltip-clipped') && node.scrollWidth <= node.clientWidth) return;
      current = node;
      const open = () => {
        if (node.isConnected && node.getClientRects().length) setTip(readTip(node));
      };
      if (delay) timer = window.setTimeout(open, delay);
      else open();
    }
    function enter(event: PointerEvent) {
      const node = trigger(event.target);
      if (node && node !== current && event.pointerType !== 'touch') show(node, 350);
    }
    function leave(event: PointerEvent | FocusEvent) {
      if (current && trigger(event.target) === current && trigger(event.relatedTarget) !== current) hide();
    }
    function focus(event: FocusEvent) {
      if (keyboard) show(trigger(event.target), 0);
    }
    function press() {
      keyboard = false;
      hide();
    }
    function click(event: MouseEvent) {
      const node = trigger(event.target);
      if (node?.hasAttribute('data-tooltip-click')) show(node, 0);
    }
    function key(event: KeyboardEvent) {
      keyboard = true;
      if (event.key === 'Escape' && bubble.current && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      hide();
    }
    const listeners = new AbortController();
    const options = { capture: true, signal: listeners.signal };
    document.addEventListener('pointerover', enter, options);
    document.addEventListener('pointerout', leave, options);
    document.addEventListener('pointerdown', press, options);
    document.addEventListener('click', click, options);
    document.addEventListener('focusin', focus, options);
    document.addEventListener('focusout', leave, options);
    document.addEventListener('keydown', key, options);
    document.addEventListener('scroll', hide, options);
    window.addEventListener('resize', hide, options);
    window.addEventListener('blur', hide, options);
    return () => {
      window.clearTimeout(timer);
      listeners.abort();
    };
  }, []);

  useLayoutEffect(() => {
    const el = bubble.current;
    if (!tip || !el) return;
    const { anchor } = tip;
    positionTip(el, anchor);
    const focus = document.activeElement;
    const owner = focus && anchor.contains(focus) ? focus : anchor;
    const previous = owner.getAttribute('aria-describedby');
    owner.setAttribute('aria-describedby', previous ? previous + ' ' + id : id);
    // Closing a menu or replacing a row need not fire pointerout.
    const observer = new MutationObserver((changes) => {
      if (!anchor.isConnected) setTip(null);
      else if (changes.some(change => change.type === 'attributes')) setTip(readTip(anchor));
    });
    observer.observe(document.body, { childList: true, subtree: true });
    observer.observe(anchor, { attributeFilter: ['data-tooltip', 'data-tooltip-range', 'data-tooltip-warning'] });
    return () => {
      observer.disconnect();
      if (previous === null) owner.removeAttribute('aria-describedby');
      else owner.setAttribute('aria-describedby', previous);
    };
  }, [tip, id]);

  return tip ? (
    <div id={id} ref={bubble} role="tooltip" className="app-tooltip">
      {tip.text}{tip.range && <> <span className="tooltip-range">{tip.range}</span></>}
      {tip.warning && <span className="tooltip-warning">{tip.warning}</span>}
    </div>
  ) : null;
}
