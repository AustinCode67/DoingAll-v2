import { Suspense } from 'react';
import { Link, Outlet } from 'react-router';
import { Logo } from '../components/Logo';
import { ButtonLink } from '../components/ui/Button';
import { SkeletonLines } from '../components/ui/Display';
import { DemoButton } from '../features/demo/DemoButton';
import { PORTFOLIO_URL, V1_REPO_URL, V2_REPO_URL } from '../lib/site';
import { warmOnIntent } from '../lib/warm';
import styles from './PublicLayout.module.css';

/** Header + main landmark + footer for the public pages. */
export function PublicLayout() {
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to main content
      </a>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link to="/" className={styles.brand}>
            <Logo />
          </Link>
          <nav aria-label="Main" className={styles.nav}>
            <a href="/#modules">Product</a>
            <a href="/#ai">How the AI works</a>
            <a href="/#built">Built by Austin</a>
          </nav>
          <div className={styles.actions}>
            <ButtonLink to="/login" variant="ghost" {...warmOnIntent}>
              Log in
            </ButtonLink>
            <span className={styles.headerDemo}>
              <DemoButton size="md" label="Try the demo" />
            </span>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className={styles.main}>
        <Suspense
          fallback={
            <div className={styles.loading}>
              <SkeletonLines lines={4} label="Loading page…" />
            </div>
          }
        >
          <Outlet />
        </Suspense>
      </main>
      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <div className={styles.footerBrand}>
            <Logo size={24} />
            <p className={styles.tagline}>DO MORE. MANAGE LESS.</p>
            <p className={styles.byline}>Built by Austin, Software Engineering student at Sunway University</p>
          </div>
          <ul className={styles.footerLinks}>
            <li>
              <a href={PORTFOLIO_URL}>Austin's portfolio</a>
            </li>
            {V1_REPO_URL ? (
              <li>
                <a href={V1_REPO_URL}>v1 source (Spring Boot + FastAPI)</a>
              </li>
            ) : null}
            {V2_REPO_URL ? (
              <li>
                <a href={V2_REPO_URL}>v2 source</a>
              </li>
            ) : null}
          </ul>
          <p className={styles.fine}>Demo data is fictional and is deleted automatically within 24 hours.</p>
        </div>
      </footer>
    </>
  );
}
