'use client';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
  APP_BANNER_DISMISSED_KEY,
  PLAY_STORE_URL,
  appBannerHiddenOn,
  bannerSnoozeOver,
  isAndroidBrowser,
} from '@/lib/play-store';
import { PlayStoreIcon } from './play-store-icon';

/**
 * A slim bar for visitors on an Android phone's browser: "Get the Belzo eMart app" with a button to Google Play.
 * It can be closed, and then stays closed for two weeks. It never shows on a computer, on iPhone, or on the
 * checkout and payment pages.
 */
export function AppInstallBanner() {
  const pathname = usePathname() ?? '/';
  const [show, setShow] = useState(false);
  useEffect(() => {
    let snoozeOver = true;
    try {
      snoozeOver = bannerSnoozeOver(localStorage.getItem(APP_BANNER_DISMISSED_KEY));
    } catch {
      // storage blocked: show it (it just comes back on the next visit)
    }
    setShow(isAndroidBrowser(navigator.userAgent) && window.matchMedia('(max-width: 900px)').matches && snoozeOver);
  }, []);
  if (!show || appBannerHiddenOn(pathname)) return null;
  function close() {
    try {
      localStorage.setItem(APP_BANNER_DISMISSED_KEY, String(Date.now()));
    } catch {
      // ignore
    }
    setShow(false);
  }
  return (
    <div className="app-banner" role="complementary" aria-label="Get the Belzo eMart app" data-testid="app-install-banner">
      <button type="button" className="app-banner__close" onClick={close} aria-label="Close" data-testid="app-banner-close">
        ×
      </button>
      <span className="app-banner__icon">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/belzo-logo.png" alt="" width={40} height={40} />
      </span>
      <span className="app-banner__text">
        <strong>Belzo eMart app</strong>
        <small>Faster shopping, order updates and offers</small>
      </span>
      <a
        className="app-banner__cta"
        href={PLAY_STORE_URL}
        target="_blank"
        rel="noopener noreferrer"
        onClick={close}
        data-testid="app-banner-install"
      >
        <PlayStoreIcon size={16} /> Install
      </a>
    </div>
  );
}
