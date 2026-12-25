'use client';

import { useEffect } from 'react';

/**
 * Vertical-only on phones: manifest declares portrait, standalone
 * installs also try the Screen Orientation lock, and a CSS overlay
 * blocks landscape use on phone-sized touch screens. Desktop and
 * tablets (taller landscape viewport) are unaffected.
 */
export function PortraitLock() {
  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (!standalone) return;
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (o: string) => Promise<void>;
    };
    orientation?.lock?.('portrait-primary').catch(() => undefined);
  }, []);

  return (
    <div
      aria-hidden
      className="portrait-lock-overlay fixed inset-0 z-[100] hidden flex-col items-center justify-center gap-3 bg-[#0B0F0D] px-8 text-center text-[#FFFAF0]"
    >
      <span className="text-4xl" aria-hidden>
        ⟳
      </span>
      <p className="text-base font-semibold">Phone vertical rakho</p>
      <p className="text-sm opacity-70">
        ZenTechDev CRM sirf portrait mode me chalta hai.
      </p>
    </div>
  );
}
