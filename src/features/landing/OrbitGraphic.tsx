import styles from './OrbitGraphic.module.css';

/**
 * Decorative orbit graphic (pure SVG + CSS). Frozen when the visitor prefers reduced motion.
 *
 * Built as a stack of separate layers, not one SVG: the browser can only rotate a whole element on
 * the GPU (compositor). Rotating `<g>` elements inside one SVG repaints the whole drawing every
 * frame, which was the main cost Lighthouse found. Each ring is its own SVG element that is
 * rasterised once and then only rotated.
 */
export function OrbitGraphic() {
  return (
    <div className={styles.orbit} data-testid="orbit" aria-hidden="true">
      {/* Static core: glow, logo disc and the "D". Never animated. */}
      <svg className={styles.layer} viewBox="0 0 420 420" focusable="false">
        <defs>
          <radialGradient id="orbit-core" cx="50%" cy="50%" r="50%">
            <stop offset="0" stopColor="#a9bdff" stopOpacity="0.9" />
            <stop offset="0.6" stopColor="#7c9cff" stopOpacity="0.25" />
            <stop offset="1" stopColor="#7c9cff" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="210" cy="210" r="120" fill="url(#orbit-core)" />
        <circle cx="210" cy="210" r="34" fill="#0d1732" stroke="#bfcbff" strokeOpacity="0.6" />
        <path fill="#a9bdff" fillRule="evenodd" d="M198 194h10c9 0 14 6 14 16s-5 16-14 16h-10v-32Zm8 7v18h2c4 0 6-3 6-9s-2-9-6-9h-2Z" />
      </svg>

      <svg className={`${styles.layer} ${styles.ringSlow}`} data-ring="slow" viewBox="0 0 420 420" focusable="false">
        <defs>
          <linearGradient id="orbit-ring-slow" x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#a9bdff" stopOpacity="0.55" />
            <stop offset="0.5" stopColor="#a78bfa" stopOpacity="0.35" />
            <stop offset="1" stopColor="#67e8f9" stopOpacity="0.55" />
          </linearGradient>
        </defs>
        <circle cx="210" cy="210" r="150" fill="none" stroke="url(#orbit-ring-slow)" strokeWidth="1.2" strokeDasharray="2 6" />
        <circle cx="360" cy="210" r="7" fill="#67e8f9" />
        <circle cx="60" cy="210" r="4" fill="#a78bfa" />
      </svg>

      <svg className={`${styles.layer} ${styles.ringFast}`} data-ring="fast" viewBox="0 0 420 420" focusable="false">
        <defs>
          <linearGradient id="orbit-ring-fast" x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#a9bdff" stopOpacity="0.55" />
            <stop offset="0.5" stopColor="#a78bfa" stopOpacity="0.35" />
            <stop offset="1" stopColor="#67e8f9" stopOpacity="0.55" />
          </linearGradient>
        </defs>
        <ellipse cx="210" cy="210" rx="190" ry="96" fill="none" stroke="url(#orbit-ring-fast)" strokeWidth="1.2" />
        <circle cx="400" cy="210" r="6" fill="#a9bdff" />
        <circle cx="20" cy="210" r="5" fill="#67e8f9" />
      </svg>

      <svg className={`${styles.layer} ${styles.ringTilt}`} data-ring="tilt" viewBox="0 0 420 420" focusable="false">
        <defs>
          <linearGradient id="orbit-ring-tilt" x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#a9bdff" stopOpacity="0.55" />
            <stop offset="0.5" stopColor="#a78bfa" stopOpacity="0.35" />
            <stop offset="1" stopColor="#67e8f9" stopOpacity="0.55" />
          </linearGradient>
        </defs>
        <ellipse cx="210" cy="210" rx="96" ry="190" fill="none" stroke="url(#orbit-ring-tilt)" strokeWidth="1" strokeOpacity="0.7" />
        <circle cx="210" cy="20" r="5" fill="#a78bfa" />
      </svg>
    </div>
  );
}
