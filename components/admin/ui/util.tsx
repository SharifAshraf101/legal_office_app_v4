// Small helpers of the shared admin components.
//
//   cx('sa-btn', primary && 'sa-btn-primary')      -> class string
//   <Icon name="fa-gauge" />                       -> decorative Font Awesome icon (aria-hidden)
//   <Icon name="fa-arrow-left" flip />             -> mirrored in right-to-left: use for back / forward /
//                                                     next / previous arrows and chevrons, never for
//                                                     up/down, charts or trend arrows
//   usePortalHost()                                -> the element popovers and dialogs are portalled into
//                                                     (inside .sa-root, so the console's CSS applies)

import { useEffect, useState } from 'react';

export const cx = (...parts: Array<string | false | null | undefined>): string =>
  parts.filter(Boolean).join(' ');

export function Icon({ name, flip, className }: { name: string; flip?: boolean; className?: string }) {
  return <i className={cx('fa-solid', name, 'sa-icon', flip && 'sa-flip-rtl', className)} aria-hidden="true" />;
}

export const PORTAL_ID = 'sa-portal';

export function usePortalHost(): HTMLElement | null {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setHost(document.getElementById(PORTAL_ID));
  }, []);
  return host;
}

let counter = 0;
/** A stable id for label/control pairs (React 18's useId gives ":r1:" which is awkward in selectors). */
export function useStableId(prefix: string): string {
  const [id] = useState(() => `${prefix}-${++counter}`);
  return id;
}
