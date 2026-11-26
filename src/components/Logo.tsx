import { useId } from 'react';
import styles from './Logo.module.css';

/** DoingAll logo: v1's mark (frontend/public/favicon.svg) + wordmark. */
export function Logo({ size = 32 }: { size?: number }) {
  const gradient = useId();
  return (
    <span className={styles.logo} role="img" aria-label="DoingAll">
      <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#a5baff" />
            <stop offset="1" stopColor="#747deb" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="60" height="60" rx="18" fill={`url(#${gradient})`} stroke="#bfcbff" strokeOpacity=".5" />
        <path fill="#0d1732" fillRule="evenodd" d="M20 17h10c10 0 16 6 16 15s-6 15-16 15H20V17Zm9 8v14h2c4 0 7-2 7-7s-3-7-7-7h-2Z" />
      </svg>
      <span className={styles.word} aria-hidden="true">
        Doing<span className={styles.accent}>All</span>
      </span>
    </span>
  );
}
