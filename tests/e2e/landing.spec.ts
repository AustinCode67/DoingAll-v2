import { expect, test } from '@playwright/test';
import { IS_DEV_SERVER, stubWarm } from './helpers.ts';

// Each ring is its own element (so the browser can rotate it on the GPU); data-ring marks them.
const ORBIT_RINGS = '[data-testid="orbit"] [data-ring]';

const animatedRings = (page: import('@playwright/test').Page) =>
  page.locator(ORBIT_RINGS).evaluateAll((els) => els.filter((el) => getComputedStyle(el).animationName !== 'none').length);

test('orbit graphic animates normally', async ({ page }) => {
  await stubWarm(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  expect(await animatedRings(page)).toBeGreaterThanOrEqual(3);
});

test('reduced motion: the orbit is frozen and nothing on the landing page animates', async ({ page }) => {
  await stubWarm(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByTestId('orbit')).toBeVisible();
  expect(await animatedRings(page)).toBe(0);
  const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
  expect(running).toBe(0);
});

test('landing downloads no workspace or form code, and warms the database at most once', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(new URL(r.url()).pathname));
  let warms = 0;
  await page.route('**/api/warm', (route) => {
    warms += 1;
    return route.fulfill({ status: 204 });
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // Intent signals (hover/focus) must not download anything or warm twice.
  await page.getByRole('main').getByRole('button', { name: 'Try the live demo' }).hover();
  await page.getByRole('banner').getByRole('link', { name: 'Log in' }).hover();
  await page.getByRole('banner').getByRole('link', { name: 'Log in' }).focus();
  await page.waitForLoadState('networkidle');

  const lazyCode = requests.filter((p) => /WorkspaceRoute|LoginPage|RegisterPage|JoinPage|ComponentGallery|features\/(auth|workspace|dev)\//.test(p));
  expect(lazyCode).toEqual([]);
  expect(warms).toBe(1);

  // Client-side navigation to /login mounts another warming page: still throttled (4 minutes).
  await page.getByRole('banner').getByRole('link', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Log in');
  expect(warms).toBe(1);
});

for (const path of ['/', '/login']) {
  test(`no layout shift while ${path} loads`, async ({ page }) => {
    // `vite dev` injects each lazy chunk's CSS with JavaScript after the chunk runs, so a dev page
    // can paint once unstyled. Production builds load that CSS first: measure there.
    test.skip(IS_DEV_SERVER, 'Layout shift is measured against the production build (npm run preview).');
    await stubWarm(page);
    await page.addInitScript(() => {
      const w = window as unknown as { shifts: { value: number; what: string[] }[] };
      w.shifts = [];
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as unknown as { value: number; hadRecentInput: boolean; sources: { node?: Element; previousRect: DOMRect; currentRect: DOMRect }[] }[]) {
          if (entry.hadRecentInput) continue;
          const what = entry.sources.map((s) => `${s.node?.nodeName}.${String(s.node?.className).slice(0, 40)} y ${Math.round(s.previousRect.y)}->${Math.round(s.currentRect.y)}, h ${Math.round(s.previousRect.height)}->${Math.round(s.currentRect.height)}`);
          w.shifts.push({ value: entry.value, what });
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(500); // let late shifts (fonts, lazy chunks) be reported
    const shifts = await page.evaluate(() => (window as unknown as { shifts: { value: number; what: string[] }[] }).shifts);
    const total = shifts.reduce((sum, s) => sum + s.value, 0);
    expect(total, `layout shifts: ${JSON.stringify(shifts)}`).toBeLessThan(0.01);
  });
}

// ---- Hero redesign: gradient headline, workflow diagram, feature cards, product frame ----

const luminance = ([r, g, b]: number[]) => {
  const [lr, lg, lb] = [r, g, b].map((c) => {
    const v = c! / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lr! + 0.7152 * lg! + 0.0722 * lb!;
};
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
const hex = (value: string) => [1, 3, 5].map((i) => Number.parseInt(value.trim().slice(i, i + 2), 16));
const over = (top: number[], alpha: number, bottom: number[]) => top.map((c, i) => c * alpha + bottom[i]! * (1 - alpha));

test('gradient headline word: every colour stop is at least 4.5:1 on the darkest-to-lightest hero background', async ({ page }) => {
  await stubWarm(page);
  await page.goto('/');
  const word = page.locator('h1 span');
  await expect(word).toHaveText('in minutes');
  const { stops, bg, accent, violet, gradient } = await page.evaluate(() => {
    const v = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name);
    return {
      stops: [v('--color-blue'), v('--color-violet'), v('--color-cyan')],
      bg: v('--color-bg'),
      accent: v('--color-accent'),
      violet: v('--color-violet'),
      gradient: getComputedStyle(document.querySelector('h1 span')!).backgroundImage,
    };
  });
  // The word really is painted from the brand gradient (background-clip: text).
  expect(gradient).toContain('linear-gradient');
  // Lightest background the hero can have behind the word: the page colour with both hero glows
  // (accent 14%, violet 8%, as in LandingPage.module.css) stacked on it. That is the worst case for light text.
  const lightest = over(hex(violet), 0.08, over(hex(accent), 0.14, hex(bg)));
  for (const stop of stops) {
    expect(contrast(hex(stop), hex(bg)), `${stop} on plain background`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(hex(stop), lightest), `${stop} on glow`).toBeGreaterThanOrEqual(4.5);
  }
});

test('workflow diagram: the four steps are an ordered list for screen readers; lines and glows are hidden from them', async ({ page }) => {
  await stubWarm(page);
  await page.goto('/');
  const steps = page.getByRole('list', { name: /four steps/ });
  await expect(steps.getByRole('listitem')).toHaveCount(4);
  const titles = await steps.locator('strong').allTextContents();
  expect(titles).toEqual(['Goal entered', 'AI drafts steps', 'Team assigns tasks', 'Run launched']);
  // Connector lines are decorative.
  const hiddenLinks = await steps.locator('li > span[aria-hidden="true"]').count();
  expect(hiddenLinks).toBeGreaterThanOrEqual(3);
  // The orbit backdrop is decorative too.
  expect(await page.locator('[data-testid="orbit"]').evaluate((el) => el.closest('[aria-hidden="true"]') !== null)).toBe(true);
});

test('workflow diagram lines glow and animate, and are static under reduced motion', async ({ page }) => {
  await stubWarm(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const pulses = () =>
    page.locator('ol[aria-label*="four steps"] li > span[aria-hidden="true"]').evaluateAll(
      (els) => els.filter((el) => getComputedStyle(el, '::before').animationName !== 'none').length,
    );
  expect(await pulses()).toBe(3);
  // The glow is a static box-shadow (painted once), not a filter that would be recomputed every frame.
  const glow = await page.locator('ol[aria-label*="four steps"] li > span[class*="link"]').first().evaluate((el) => ({ shadow: getComputedStyle(el).boxShadow, filter: getComputedStyle(el).filter }));
  expect(glow.shadow).not.toBe('none');
  expect(glow.filter).toBe('none');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await pulses()).toBe(0);
});

test('workflow diagram is a 2x2 loop from 768px and one vertical column below it', async ({ page }) => {
  await stubWarm(page);
  const cardBoxes = async () => page.locator('ol[aria-label*="four steps"] > li').evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ x: Math.round(r.x), y: Math.round(r.y) })));
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto('/');
  const wide = await cardBoxes();
  expect(wide[0]!.y).toBe(wide[1]!.y); // 1 and 2 share a row
  expect(wide[1]!.x).toBeGreaterThan(wide[0]!.x);
  expect(wide[2]!.x).toBe(wide[1]!.x); // 3 sits under 2
  expect(wide[3]!.x).toBe(wide[0]!.x); // 4 sits under 1
  await page.setViewportSize({ width: 767, height: 900 });
  const narrow = await cardBoxes();
  expect(new Set(narrow.map((b) => b.x)).size).toBe(1);
  expect(narrow.map((b) => b.y)).toEqual([...narrow.map((b) => b.y)].sort((a, b) => a - b));
});

test('hero calls to action, RM0 line, feature cards and product frame', async ({ page }) => {
  await stubWarm(page);
  await page.goto('/');
  const main = page.getByRole('main');
  await expect(main.getByText('Workflow management with AI assist')).toBeVisible();
  await expect(main.getByRole('button', { name: 'Try the live demo' })).toBeVisible();
  const how = main.getByRole('link', { name: 'See how it works' });
  await expect(how).toHaveAttribute('href', '/#features');
  await expect(main.getByText('Free to try, no card needed')).toBeVisible();
  await expect(main.getByText('RM0')).toHaveCount(0); // RM0 describes the hosting budget in the docs, not the visitor offer
  // No invented statistics: nothing like "10,000+" or "99%" in the hero.
  await expect(page.locator('section[aria-labelledby="hero-title"]')).not.toContainText(/\d[\d,.]*\s*(\+|%|k\b)/i);

  await how.click();
  await expect(page.locator('#features')).toBeInViewport();

  const features = page.locator('#features li');
  await expect(features).toHaveCount(3);
  await expect(features.locator('h3')).toHaveText(['AI-assisted drafts', 'Task board', 'Team and roles']);
  await expect(page.getByRole('link', { name: 'Learn more about task board' })).toHaveAttribute('href', '/#product');

  const shot = page.locator('#product img');
  await shot.scrollIntoViewIfNeeded();
  await expect(shot).toHaveAttribute('alt', /task board/i);
  await expect.poll(() => shot.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator('#product li').first()).toBeVisible();
});

test('brand tagline lives in the footer and the meta description; the hero keeps its own headline', async ({ page }) => {
  await stubWarm(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Plan work in minutes');
  await expect(page.getByRole('contentinfo').getByText('DO MORE. MANAGE LESS.')).toBeVisible();
  await expect(page.getByRole('main').getByText('DO MORE. MANAGE LESS.')).toHaveCount(0);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /^DO MORE\. MANAGE LESS\. DoingAll is/);
});

test('team and roles: the feature link goes to its own section with a plain-text role table', async ({ page }) => {
  await stubWarm(page);
  await page.goto('/');
  const link = page.getByRole('link', { name: 'Learn more about team and roles' });
  await expect(link).toHaveAttribute('href', '/#team');
  await link.click();
  const section = page.locator('#team');
  await expect(section).toBeInViewport();
  await expect(section.getByRole('heading', { level: 2, name: 'Team and roles' })).toBeVisible();
  const table = section.getByRole('table', { name: 'What each role can do' });
  await expect(table.getByRole('columnheader')).toHaveText(['Can they…', 'Owner', 'Admin', 'Member']);
  const memberLaunch = table.getByRole('row', { name: /Launch workflows/ });
  await expect(memberLaunch.getByRole('cell')).toHaveText(['Yes', 'Yes', 'No']);
  const status = table.getByRole('row', { name: /Change a task/ });
  await expect(status.getByRole('cell')).toHaveText(['Yes', 'Yes', 'Assigned only']);
});

test('role table stays readable at 320px: no cell overflows and no word is split', async ({ page }) => {
  await stubWarm(page);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/');
  const problems = await page.locator('#team table').evaluate((table) =>
    [...table.querySelectorAll<HTMLElement>('th, td')].flatMap((cell) => {
      const out: string[] = [];
      if (cell.scrollWidth > cell.clientWidth) out.push(`overflow in "${cell.textContent}"`);
      // A whole word never breaks: a single-word cell's text must sit on one line (one line box).
      const words = (cell.textContent ?? '').trim().split(/\s+/);
      const range = document.createRange();
      range.selectNodeContents(cell);
      if (words.length === 1 && range.getClientRects().length > 1) out.push(`split "${cell.textContent}"`);
      return out;
    }),
  );
  expect(problems).toEqual([]);
  const widths = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
  expect(widths.scroll).toBeLessThanOrEqual(widths.inner);
});

// ---- Hero performance (Lighthouse found ~1.3 s of rendering from the hero animations) ----

test('hero animations only move transform and opacity, so they run on the GPU and never repaint', async ({ page }) => {
  await stubWarm(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  await expect(page.getByTestId('orbit')).toBeVisible();
  const animated = await page.evaluate(() =>
    document.getAnimations().map((a) => {
      const keyframes = (a.effect as KeyframeEffect).getKeyframes();
      const properties = new Set(keyframes.flatMap((k) => Object.keys(k)).filter((p) => !['offset', 'easing', 'composite', 'computedOffset'].includes(p)));
      return { name: (a as CSSAnimation).animationName, properties: [...properties].sort() };
    }),
  );
  // 3 orbit rings + 3 travelling lights on the connector lines.
  expect(animated.length).toBeGreaterThanOrEqual(6);
  for (const a of animated) expect(['opacity', 'transform'], `animation "${a.name}" animates ${a.properties.join(', ')}`).toEqual(expect.arrayContaining(a.properties));
});

test('hero animations pause while the hero is scrolled out of view and resume when it is back', async ({ page }) => {
  await stubWarm(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  const ring = page.locator('[data-testid="orbit"] [data-ring]').first();
  const light = page.locator('ol[aria-label*="four steps"] li > span[class*="link"]').first();
  const state = (el: typeof ring) => el.evaluate((node) => ({ own: getComputedStyle(node).animationPlayState, before: getComputedStyle(node, '::before').animationPlayState }));

  await expect.poll(async () => (await state(ring)).own).toBe('running');
  await expect.poll(async () => (await state(light)).before).toBe('running');

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(async () => (await state(ring)).own).toBe('paused');
  await expect.poll(async () => (await state(light)).before).toBe('paused');

  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(async () => (await state(ring)).own).toBe('running');
  await expect.poll(async () => (await state(light)).before).toBe('running');
});

// ---- Phase 10: byline and no links to v1 ----

test('the "Built by Austin" section and the footer say Austin is a Software Engineering student at Sunway University', async ({ page }) => {
  await stubWarm(page);
  await page.goto('/');
  await expect(page.locator('#built')).toContainText('Software Engineering student at Sunway University');
  await expect(page.getByRole('contentinfo')).toContainText('Built by Austin, Software Engineering student at Sunway University');
});

test('nothing on the landing page links to the v1 demo or the v1 repository', async ({ page }) => {
  await stubWarm(page);
  await page.goto('/');
  const hrefs = await page.locator('a[href]').evaluateAll((els) => els.map((el) => el.getAttribute('href') ?? ''));
  const v1 = hrefs.filter((h) => /onrender\.com|doingall-portfolio|github\.com\/[^/]+\/DoingAll\/?$/i.test(h));
  expect(v1).toEqual([]);
  // The footer links to the portfolio and to the v2 source repository (V2_REPO_URL in src/lib/site.ts), and to nothing else.
  const footer = await page.getByRole('contentinfo').locator('a[href]').evaluateAll((els) => els.map((el) => el.getAttribute('href')));
  expect(footer).toEqual(['https://austin-zachary-portfolio-v2.netlify.app', 'https://github.com/AustinCode67/DoingAll-v2']);
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'v2 source' })).toHaveAttribute('href', 'https://github.com/AustinCode67/DoingAll-v2');
});

// ---- Copy: one label for both demo buttons, and the header one never wraps or overflows ----

test('both demo buttons say "Try the live demo", and the header one stays on one line and above 44 px', async ({ page }) => {
  await stubWarm(page);
  for (const width of [520, 600, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const header = page.getByRole('banner').getByRole('button', { name: 'Try the live demo' });
    await expect(header, `header button at ${width}px`).toBeVisible();
    await expect(page.getByRole('main').getByRole('button', { name: 'Try the live demo' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try the demo', exact: true })).toHaveCount(0);
    const m = await header.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const label = document.createRange();
      label.selectNodeContents(el.querySelector('span')!);
      const bar = el.closest('header') as HTMLElement;
      return { height: box.height, right: box.right, lines: label.getClientRects().length, viewport: window.innerWidth, overflow: bar.scrollWidth > bar.clientWidth, hasIcon: el.querySelector('svg') !== null };
    });
    expect(m.lines, `label lines at ${width}px`).toBe(1);
    expect(m.height, `height at ${width}px`).toBeGreaterThanOrEqual(44);
    expect(m.right, `right edge at ${width}px`).toBeLessThanOrEqual(m.viewport);
    expect(m.overflow, `header overflow at ${width}px`).toBe(false);
    expect(m.hasIcon).toBe(true);
  }
});

test('below 520px the header demo button is hidden (the hero has one) and the header does not overflow', async ({ page }) => {
  await stubWarm(page);
  for (const width of [320, 390, 480, 519]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    await expect(page.getByRole('banner').getByRole('button', { name: 'Try the live demo' })).toBeHidden();
    await expect(page.getByRole('main').getByRole('button', { name: 'Try the live demo' })).toBeVisible();
    const overflow = await page.getByRole('banner').evaluate((bar) => bar.scrollWidth > bar.clientWidth);
    expect(overflow, `header overflow at ${width}px`).toBe(false);
  }
});

// ---- Hero diagram layout: the "D" emblem is fully visible and the orbit stays inside the diagram ----

test('the "D" emblem sits at the centre of the diagram with clear space around it, at every desktop width', async ({ page }) => {
  await stubWarm(page);
  for (const width of [768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await expect(page.getByTestId('orbit')).toBeVisible();
    const g = await page.evaluate(() => {
      const figure = document.querySelector('figure')!;
      const box = figure.getBoundingClientRect();
      const disc = figure.querySelector('[data-testid="orbit"] circle[r="34"]')!.getBoundingClientRect(); // the emblem's disc (a static layer)
      const cx = disc.x + disc.width / 2;
      const cy = disc.y + disc.height / 2;
      const radius = disc.width / 2;
      const cards = [...figure.querySelectorAll('ol > li')].map((li) => li.getBoundingClientRect());
      const clearance = Math.min(...cards.map((c) => Math.hypot(cx - Math.max(c.left, Math.min(cx, c.right)), cy - Math.max(c.top, Math.min(cy, c.bottom))) - radius));
      return { offX: Math.abs(cx - (box.x + box.width / 2)), offY: Math.abs(cy - (box.y + box.height / 2)), clearance, radius, rows: [cards[0]!.height, cards[3]!.height] };
    });
    expect(g.offX, `emblem off-centre horizontally at ${width}px`).toBeLessThanOrEqual(2);
    expect(g.offY, `emblem off-centre vertically at ${width}px`).toBeLessThanOrEqual(2);
    expect(g.clearance, `space between the emblem and the nearest card at ${width}px`).toBeGreaterThanOrEqual(12);
    expect(g.radius).toBeGreaterThan(20); // still a readable emblem, not shrunk away
    expect(Math.abs(g.rows[0]! - g.rows[1]!), 'both card rows are the same height, so the crossing is the exact centre').toBeLessThanOrEqual(1);
  }
});

test('the orbit is clipped to the diagram: no ring or dot can reach past the outer card edges', async ({ page }) => {
  await stubWarm(page);
  for (const width of [768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const g = await page.evaluate(() => {
      const figure = document.querySelector('figure')!;
      const box = figure.getBoundingClientRect();
      const clip = figure.querySelector('[data-testid="orbit"]')!.parentElement as HTMLElement;
      const c = clip.getBoundingClientRect();
      const orbit = figure.querySelector('[data-testid="orbit"]')!.getBoundingClientRect();
      const ol = figure.querySelector('ol')!.getBoundingClientRect();
      return { overflow: getComputedStyle(clip).overflow, ariaHidden: clip.getAttribute('aria-hidden'), z: getComputedStyle(clip).zIndex, sameBox: [c.left - ol.left, c.top - ol.top, c.right - ol.right, c.bottom - ol.bottom].map((n) => Math.abs(n)), side: orbit.height, boxHeight: box.height };
    });
    expect(g.overflow).toBe('hidden');
    expect(g.ariaHidden).toBe('true');
    expect(Number(g.z), 'the orbit is behind the cards').toBeLessThan(0);
    expect(Math.max(...g.sameBox), `the clip covers exactly the diagram at ${width}px`).toBeLessThanOrEqual(1);
    // The farthest ring dot is about 47% of the orbit's side from the centre: it must fit inside half the box height.
    expect(0.47 * g.side, `farthest ring point vs half the diagram height at ${width}px`).toBeLessThan(g.boxHeight / 2);
  }
});

test('in the stacked layout (below 768px) the orbit is hidden and the cards keep their order and arrows', async ({ page }) => {
  await stubWarm(page);
  for (const width of [390, 767]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await expect(page.getByTestId('orbit')).toBeHidden();
    const steps = page.getByRole('list', { name: /four steps/ });
    await expect(steps.getByRole('listitem')).toHaveCount(4);
    expect(await steps.locator('strong').allTextContents()).toEqual(['Goal entered', 'AI drafts steps', 'Team assigns tasks', 'Run launched']);
  }
});
