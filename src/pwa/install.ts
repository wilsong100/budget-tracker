export interface InstallProbe {
  userAgent: string;
  touchPoints: number;
  /** Already running from the Home Screen. */
  standalone: boolean;
}

/** Whether to explain Add to Home Screen: iPhone and iPad have no install prompt of their own. */
export function needsHomeScreenGuide(p: InstallProbe): boolean {
  if (p.standalone) return false;
  // iPadOS calls itself a Mac, but a Mac has no touch screen.
  return (
    /iPhone|iPad|iPod/.test(p.userAgent) || (/Macintosh/.test(p.userAgent) && p.touchPoints > 1)
  );
}

export function isStandalone(): boolean {
  return (
    (navigator as { standalone?: boolean }).standalone === true ||
    matchMedia('(display-mode: standalone)').matches
  );
}

export const showHomeScreenGuide = (): boolean =>
  needsHomeScreenGuide({
    userAgent: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints,
    standalone: isStandalone(),
  });
