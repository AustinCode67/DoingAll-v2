import { Bot, CheckCircle2, ClipboardList, PenLine, ShieldCheck, Sparkles, Users, Workflow, Contact } from 'lucide-react';
import { ButtonLink } from '../../components/ui/Button';
import { PORTFOLIO_URL } from '../../lib/site';
import { useWarmDatabase, warmOnIntent } from '../../lib/warm';
import { DemoButton } from '../demo/DemoButton';
import { ArchitectureDiagram } from './ArchitectureDiagram';
import { OrbitGraphic } from './OrbitGraphic';
import styles from './LandingPage.module.css';

const MODULES = [
  { icon: Contact, title: 'Customers', text: 'Leads, active and inactive customers with search, filters and notes in one list.' },
  { icon: ClipboardList, title: 'Tasks', text: 'A list and a board view with priorities, due dates, owners and overdue filters.' },
  { icon: Users, title: 'Team', text: 'Owner, admin and member roles, and invitations by a copyable link.' },
  { icon: Workflow, title: 'Workflows', text: 'Repeatable step-by-step processes. Launch one and every step becomes a task.' },
  { icon: Bot, title: 'AI Studio', text: 'Draft, review and analyse workflows, and get suggestions from your own numbers.' },
];

const AI_STEPS = [
  { icon: PenLine, title: 'You describe a goal', text: 'For example "onboard new clients from first enquiry to signed contract".' },
  { icon: Sparkles, title: 'AI drafts a plan', text: 'A small open model on Cloudflare Workers AI suggests ordered steps with priorities and due days.' },
  { icon: ShieldCheck, title: 'Strict checks, honest labels', text: 'Every answer is validated against a strict schema. If AI is unavailable, clear rules take over, and each result says whether it is AI-generated or rule-based.' },
  { icon: CheckCircle2, title: 'You decide', text: 'AI never saves anything. You edit the draft and save it yourself.' },
];

const STACK = ['React 19', 'TypeScript', 'Vite', 'Hono', 'Cloudflare Workers', 'Neon Postgres', 'Workers AI', 'Zod', 'TanStack Query', 'Vitest', 'Playwright', 'axe'];

export function LandingPage() {
  useWarmDatabase();
  return (
    <div className={styles.landing}>
      <title>DoingAll | AI-Powered Business Management</title>
      <section className={styles.hero} aria-labelledby="hero-title">
        <div className={styles.heroText}>
          <p className={styles.eyebrow}>AI-powered business management</p>
          <h1 id="hero-title" className={styles.title}>
            DO MORE. <span className={styles.gradient}>MANAGE LESS.</span>
          </h1>
          <p className={styles.lead}>
            DoingAll keeps customers, tasks, your team and repeatable workflows in one calm workspace, with an AI assistant that drafts plans you review before
            anything is saved.
          </p>
          <div className={styles.ctas}>
            <DemoButton />
            <ButtonLink to="/register" variant="secondary" size="lg" {...warmOnIntent}>
              Create your workspace
            </ButtonLink>
          </div>
          <p className={styles.note}>No sign-up needed for the demo. It resets automatically within 24 hours.</p>
        </div>
        <div className={styles.heroArt}>
          <OrbitGraphic />
        </div>
      </section>

      <section id="modules" className={styles.section} aria-labelledby="modules-title">
        <h2 id="modules-title" className={styles.sectionTitle}>
          Everything a small team runs on
        </h2>
        <ul className={styles.modules}>
          {MODULES.map(({ icon: Icon, title, text }) => (
            <li key={title} className={styles.module}>
              <span className={styles.moduleIcon}>
                <Icon size={22} aria-hidden="true" />
              </span>
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section id="ai" className={styles.section} aria-labelledby="ai-title">
        <h2 id="ai-title" className={styles.sectionTitle}>
          How the AI works
        </h2>
        <ol className={styles.steps}>
          {AI_STEPS.map(({ icon: Icon, title, text }, i) => (
            <li key={title} className={styles.step}>
              <span className={styles.stepNumber} aria-hidden="true">
                {i + 1}
              </span>
              <Icon size={22} aria-hidden="true" className={styles.stepIcon} />
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="built" className={styles.section} aria-labelledby="built-title">
        <h2 id="built-title" className={styles.sectionTitle}>
          Built by Austin
        </h2>
        <p className={styles.sectionLead}>
          A full-stack portfolio project, designed, built and tested end to end. One Cloudflare Worker serves the app and the API, with the database and AI
          on free tiers.
        </p>
        <ArchitectureDiagram />
        <h3 className={styles.stackTitle}>Tech stack</h3>
        <ul className={styles.stack}>
          {STACK.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <p className={styles.portfolio}>
          <a href={PORTFOLIO_URL}>More of Austin's work on the portfolio</a>
        </p>
      </section>
    </div>
  );
}
