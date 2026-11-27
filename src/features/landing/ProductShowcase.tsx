import desktopShot from './assets/product-board-desktop.webp';
import mobileShot from './assets/product-board-mobile.webp';
import styles from './ProductShowcase.module.css';

/**
 * A real screenshot of the DoingAll task board (captured from the running app with sample data,
 * cropped to the board) inside a browser-style frame. Phones get a screenshot of the app's own
 * phone layout so the text stays readable. The badges are real text on top of the frame.
 */
export function ProductShowcase() {
  return (
    <section id="product" className={styles.section} aria-labelledby="product-title">
      <h2 id="product-title" className={styles.title}>
        See the board your team works from
      </h2>
      <p className={styles.lead}>
        This is the real DoingAll task board, captured from the app with sample data. Move a task between To do, In progress and Done, or switch to a list.
      </p>

      <div className={styles.stage}>
        <span className={styles.glow} aria-hidden="true" />
        <div className={styles.frame}>
          <div className={styles.chrome} aria-hidden="true">
            <span className={styles.dots}>
              <i />
              <i />
              <i />
            </span>
            <span className={styles.tab}>DoingAll · Tasks</span>
          </div>
          <div className={styles.shot}>
            <picture>
              <source media="(max-width: 767px)" srcSet={mobileShot} width="390" height="740" />
              <img
                src={desktopShot}
                width="1280"
                height="700"
                loading="lazy"
                decoding="async"
                alt="The DoingAll task board with three columns: To do, In progress and Done. Each task card shows a priority, a due date and a status menu."
              />
            </picture>
          </div>
        </div>

        <ul className={styles.badges} aria-label="About this screenshot">
          <li className={styles.badge}>
            <span className={`${styles.dot} ${styles.dotSample}`} aria-hidden="true" />
            Sample data, not a real company
          </li>
          <li className={`${styles.badge} ${styles.badgeStatus}`}>
            <span className={styles.statuses}>
              <span className={`${styles.dot} ${styles.dotTodo}`} aria-hidden="true" />
              To do
            </span>
            <span className={styles.statuses}>
              <span className={`${styles.dot} ${styles.dotProgress}`} aria-hidden="true" />
              In progress
            </span>
            <span className={styles.statuses}>
              <span className={`${styles.dot} ${styles.dotDone}`} aria-hidden="true" />
              Done
            </span>
          </li>
        </ul>
      </div>
    </section>
  );
}
