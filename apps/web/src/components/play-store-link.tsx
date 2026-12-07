import { PLAY_STORE_URL } from '@/lib/play-store';
import { PlayStoreIcon } from './play-store-icon';

/** Footer button: opens the Belzo eMart app page on Google Play. */
export function PlayStoreLink({ className = '' }: { className?: string }) {
  return (
    <a
      href={PLAY_STORE_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={`play-badge ${className}`.trim()}
      aria-label="Get the Belzo eMart app on Google Play"
      title="Get it on Google Play"
      data-testid="footer-play-store"
    >
      <PlayStoreIcon size={22} />
      <span className="play-badge__text">
        <small>GET IT ON</small>
        <strong>Google Play</strong>
      </span>
    </a>
  );
}
