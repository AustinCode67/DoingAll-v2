import { Rocket, Sparkles, Target, Users } from 'lucide-react';
import { OrbitGraphic } from './OrbitGraphic';
import styles from './HeroFlow.module.css';

const STEPS = [
  { icon: Target, title: 'Goal entered', text: 'You describe what needs to get done.', link: styles.toRight },
  { icon: Sparkles, title: 'AI drafts steps', text: 'A draft you review. Nothing is saved for you.', link: styles.toDown },
  { icon: Users, title: 'Team assigns tasks', text: 'You set owners, priorities and due days.', link: styles.toLeft },
  { icon: Rocket, title: 'Run launched', text: 'One task per step, tracked until done.', link: null },
];

/**
 * The hero's workflow diagram: four cards joined by glowing lines. The ordered list of cards is the
 * text alternative (screen readers get the four steps in order); lines, glows and the step numbers are
 * decorative and hidden from them. Lines animate with CSS only and are static for reduced motion.
 *
 * The brand orbit sits behind the cards, inside this component's own box and clipped to it, so no ring
 * or dot can reach past the outer card edges. It is centred on the crossing of the gaps between the
 * four cards, where the "D" emblem is meant to be seen.
 */
export function HeroFlow() {
  return (
    <figure className={styles.flow}>
      <div className={styles.orbitClip} aria-hidden="true">
        <OrbitGraphic />
      </div>
      <ol className={styles.steps} aria-label="How a DoingAll workflow runs, in four steps">
        {STEPS.map(({ icon: Icon, title, text, link }, i) => (
          <li key={title} className={styles.card} style={{ gridArea: `s${i + 1}` }}>
            <span className={styles.badge} aria-hidden="true">
              <Icon size={20} />
            </span>
            <span className={styles.number} aria-hidden="true">
              {i + 1}
            </span>
            <strong className={styles.title}>{title}</strong>
            <span className={styles.text}>{text}</span>
            {link ? <span className={`${styles.link} ${link}`} aria-hidden="true" /> : null}
          </li>
        ))}
      </ol>
    </figure>
  );
}
