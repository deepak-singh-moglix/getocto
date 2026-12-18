import { RenderMode, ServerRoute } from '@angular/ssr';
import { POSTS, PERSONAS } from './site/site-data';

/**
 * The public website is pre-rendered to HTML at build time (fast, and what search engines read).
 * The apps behind a login (WhatsApp simulator, admin console, dashboard, private links) render in
 * the browser only; the API server serves them the client shell with `noindex`.
 */
export const serverRoutes: ServerRoute[] = [
  { path: 'blog/:slug', renderMode: RenderMode.Prerender, getPrerenderParams: async () => POSTS.map((p) => ({ slug: p.slug })) },
  { path: 'for/:persona', renderMode: RenderMode.Prerender, getPrerenderParams: async () => PERSONAS.map((p) => ({ persona: p.slug })) },
  ...['', 'product', 'features', 'enterprise', 'security', 'how-it-works', 'pricing', 'faq', 'about', 'contact', 'privacy', 'terms', 'blog', '404'].map(
    (path) => ({ path, renderMode: RenderMode.Prerender as const }),
  ),
  { path: '**', renderMode: RenderMode.Client },
];
