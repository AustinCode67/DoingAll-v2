import { ArrowRight, Bot, CheckCircle2, ClipboardList, Contact, PenLine, ShieldCheck, Sparkles, Users, Workflow } from 'lucide-react';
import { Link } from 'react-router';
import { ButtonAnchor } from '../../components/ui/Button';
import { PORTFOLIO_URL } from '../../lib/site';
import { useWarmDatabase, warmOnIntent } from '../../lib/warm';
import { DemoButton } from '../demo/DemoButton';
import { ArchitectureDiagram } from './ArchitectureDiagram';
import { HeroFlow } from './HeroFlow';
import { OrbitGraphic } from './OrbitGraphic';
import { ProductShowcase } from './ProductShowcase';
import { TeamRoles } from './TeamRoles';
import { useHeroPlayState } from './useHeroPlayState';
import styles from './LandingPage.module.css';

const FEATURES = [
  { icon: Sparkles, title: 'AI-assisted drafts', text: 'Describe a goal and get an ordered draft to edit. Nothing is saved until you say so.', href: '/#ai' },
  { icon: ClipboardList, title: 'Task board', text: 'Move work across To do, In progress and Done, or switch to a list.', href: '/#product' },
  { icon: Users, title: 'Team and roles', text: 'Owners, admins and members, with invitations by a copyable link.', href: '/#team' },
];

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
  const heroRef = useHeroPlayState<HTMLElement>(); // pauses the hero animations while it is off screen
  return (
    <div className={styles.landing}>
      <title>DoingAll | AI-Powered Business Management</title>
      <section ref={heroRef} className={styles.hero} aria-labelledby="hero-title">
        <div className={styles.heroText}>
          <p className={styles.eyebrow}>Workflow management with AI assist</p>
          <h1 id="hero-title" className={styles.title}>
            Plan work <span className={styles.gradient}>in minutes</span>
          </h1>
          <p className={styles.lead}>
            Turn a goal into ordered steps, give each one an owner, and launch it as tasks your team can track. The AI drafts, you decide.
          </p>
          <div className={styles.ctas}>
            <DemoButton />
            <ButtonAnchor href="/#features" variant="secondary" size="lg">
              See how it works
            </ButtonAnchor>
          </div>
          <p className={styles.free}>
            <CheckCircle2 size={18} aria-hidden="true" />
            <span>Free to try, no card needed</span>
          </p>
          <p className={styles.note}>
            No sign-up needed for the demo. It resets automatically within 24 hours. Prefer your own account?{' '}
            <Link to="/register" {...warmOnIntent}>
              Create your workspace
            </Link>
            .
          </p>
        </div>
        <div className={styles.heroArt}>
          <div className={styles.orbitBackdrop} aria-hidden="true">
            <OrbitGraphic />
          </div>
          <HeroFlow />
        </div>
      </section>

      <section id="features" className={styles.features} aria-labelledby="features-title">
        <h2 id="features-title" className="sr-only">
          Key features
        </h2>
        <ul className={styles.featureList}>
          {FEATURES.map(({ icon: Icon, title, text, href }) => (
            <li key={title} className={styles.feature}>
              <span className={styles.featureIcon} aria-hidden="true">
                <Icon size={22} />
              </span>
              <h3>{title}</h3>
              <p>{text}</p>
              <a href={href} className={styles.learn}>
                Learn more<span className="sr-only"> about {title.toLowerCase()}</span>
                <ArrowRight size={16} aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      </section>

      <ProductShowcase />

      <TeamRoles />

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
        <p className={styles.byline}>Austin, Software Engineering student at Sunway University</p>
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
