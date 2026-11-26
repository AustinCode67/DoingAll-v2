import styles from './OrbitGraphic.module.css';

/** Decorative orbit graphic (pure SVG + CSS). Frozen when the visitor prefers reduced motion. */
export function OrbitGraphic() {
  return (
    <svg className={styles.orbit} width="420" height="420" viewBox="0 0 420 420" aria-hidden="true" focusable="false" data-testid="orbit">
      <defs>
        <radialGradient id="orbit-core" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#a9bdff" stopOpacity="0.9" />
          <stop offset="0.6" stopColor="#7c9cff" stopOpacity="0.25" />
          <stop offset="1" stopColor="#7c9cff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="orbit-ring" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#a9bdff" stopOpacity="0.55" />
          <stop offset="0.5" stopColor="#a78bfa" stopOpacity="0.35" />
          <stop offset="1" stopColor="#67e8f9" stopOpacity="0.55" />
        </linearGradient>
      </defs>
      <circle cx="210" cy="210" r="120" fill="url(#orbit-core)" />
      <circle cx="210" cy="210" r="34" fill="#0d1732" stroke="#bfcbff" strokeOpacity="0.6" />
      <path fill="#a9bdff" fillRule="evenodd" d="M198 194h10c9 0 14 6 14 16s-5 16-14 16h-10v-32Zm8 7v18h2c4 0 6-3 6-9s-2-9-6-9h-2Z" />
      <g className={styles.ringSlow}>
        <circle cx="210" cy="210" r="150" fill="none" stroke="url(#orbit-ring)" strokeWidth="1.2" strokeDasharray="2 6" />
        <circle cx="360" cy="210" r="7" fill="#67e8f9" />
        <circle cx="60" cy="210" r="4" fill="#a78bfa" />
      </g>
      <g className={styles.ringFast}>
        <ellipse cx="210" cy="210" rx="190" ry="96" fill="none" stroke="url(#orbit-ring)" strokeWidth="1.2" />
        <circle cx="400" cy="210" r="6" fill="#a9bdff" />
        <circle cx="20" cy="210" r="5" fill="#67e8f9" />
      </g>
      <g className={styles.ringTilt}>
        <ellipse cx="210" cy="210" rx="96" ry="190" fill="none" stroke="url(#orbit-ring)" strokeWidth="1" strokeOpacity="0.7" />
        <circle cx="210" cy="20" r="5" fill="#a78bfa" />
      </g>
    </svg>
  );
}
