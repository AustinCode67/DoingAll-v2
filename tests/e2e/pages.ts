/** The public pages every accessibility and layout check runs on. */
export const PUBLIC_PAGES = [
  { name: 'landing', path: '/', h1: 'DO MORE. MANAGE LESS.', title: 'DoingAll | AI-Powered Business Management' },
  { name: 'login', path: '/login', h1: 'Log in', title: 'Log in | DoingAll' },
  { name: 'register', path: '/register', h1: 'Create your workspace', title: 'Create your workspace | DoingAll' },
  { name: 'join', path: '/join', h1: 'Join a workspace', title: 'Join a workspace | DoingAll' },
  { name: 'not-found', path: '/this-page-does-not-exist', h1: 'Page not found', title: 'Page not found | DoingAll' },
] as const;

export const GALLERY_PAGE = { name: 'components', path: '/__components', h1: 'Component gallery', title: 'Components | DoingAll (dev)' } as const;
