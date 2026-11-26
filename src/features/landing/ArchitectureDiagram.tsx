import { Bot, Cloud, Database, Globe, ShieldCheck } from 'lucide-react';
import styles from './ArchitectureDiagram.module.css';

/**
 * Architecture diagram in HTML (not an image), so it stays readable at 320px and screen
 * readers get the structure as an ordered list. Arrows are decorative CSS.
 */
export function ArchitectureDiagram() {
  return (
    <figure className={styles.figure}>
      <ol className={styles.flow} aria-label="How a request flows">
        <li className={styles.stage}>
          <div className={styles.node}>
            <Globe size={22} aria-hidden="true" />
            <strong>Browser</strong>
            <span>React single-page app</span>
          </div>
        </li>
        <li className={styles.stage}>
          <div className={`${styles.node} ${styles.worker}`}>
            <Cloud size={22} aria-hidden="true" />
            <strong>One Cloudflare Worker</strong>
            <span>Static assets + Hono API on /api/*</span>
          </div>
        </li>
        <li className={styles.stage}>
          <ul className={styles.targets} aria-label="Services the API uses">
            <li className={styles.node}>
              <Database size={22} aria-hidden="true" />
              <strong>Neon Postgres 18</strong>
              <span>Singapore · bcrypt runs inside Postgres</span>
            </li>
            <li className={styles.node}>
              <Bot size={22} aria-hidden="true" />
              <strong>Workers AI</strong>
              <span>granite model · rule-based fallback</span>
            </li>
            <li className={styles.node}>
              <ShieldCheck size={22} aria-hidden="true" />
              <strong>Rate limits + cron</strong>
              <span>Abuse protection · demo cleanup every 6 h</span>
            </li>
          </ul>
        </li>
      </ol>
      <figcaption className={styles.caption}>Everything runs on free tiers, with no server that sleeps on the request path.</figcaption>
    </figure>
  );
}
