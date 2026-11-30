'use client';

import { useLayoutEffect, useRef } from 'react';

/**
 * Makes a window fill the WORK AREA on a desktop — everything below the top
 * bar and beside the sidebar, the size of the clients screen — instead of
 * floating in the middle of it. On a phone (<= 1050px) nothing is touched.
 *
 * The designs' stylesheets size these windows with !important rules, so the
 * sizes are written inline with !important, which is the only thing that wins.
 */
const OVERLAY: Record<string, string> = {
  position: 'fixed',
  padding: '0',
  display: 'flex',
  'align-items': 'stretch',
  'justify-content': 'stretch',
};
const BOX: Record<string, string> = {
  width: '100%',
  'max-width': 'none',
  'min-width': '0',
  height: '100%',
  'max-height': 'none',
  margin: '0',
  flex: '1 1 auto',
  'box-sizing': 'border-box',
  'border-radius': '0',
};

export function useWorkAreaFill(enabled: boolean) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!enabled) return;
    const overlay = overlayRef.current;
    const box = boxRef.current;
    if (!overlay || !box) return;
    const clear = () => {
      for (const k of [...Object.keys(OVERLAY), 'inset']) overlay.style.removeProperty(k);
      for (const k of Object.keys(BOX)) box.style.removeProperty(k);
    };
    const apply = () => {
      if (window.innerWidth <= 1050) return clear();
      const bar = document.getElementById('topbar')?.getBoundingClientRect();
      const side = document.getElementById('sidebar')?.getBoundingClientRect();
      const vw = document.documentElement.clientWidth;
      const top = bar && bar.height ? Math.max(0, Math.round(bar.bottom)) : 0;
      let left = 0;
      let right = 0;
      if (side && side.width && side.height > window.innerHeight / 2) {
        if (side.left > vw / 2) right = Math.max(0, Math.round(vw - side.left));
        else left = Math.max(0, Math.round(side.right));
      }
      overlay.style.setProperty('inset', `${top}px ${right}px 0 ${left}px`, 'important');
      for (const [k, v] of Object.entries(OVERLAY)) overlay.style.setProperty(k, v, 'important');
      for (const [k, v] of Object.entries(BOX)) box.style.setProperty(k, v, 'important');
    };
    apply();
    window.addEventListener('resize', apply);
    return () => {
      window.removeEventListener('resize', apply);
      clear();
    };
  }, [enabled]);

  return { overlayRef, boxRef };
}
