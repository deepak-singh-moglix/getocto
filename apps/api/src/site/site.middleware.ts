import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { existsSync, readFileSync, statSync } from 'fs';
import { join, normalize, sep } from 'path';
import { config } from '../config';

/**
 * Serves the Angular build from the same process as the API:
 *  - the public website, pre-rendered to HTML at build time (`/`, `/features`, `/blog/...`),
 *  - the apps behind a login (`/admin`, `/chat`, `/dash`, private links): the client shell, `noindex`,
 *  - `/sitemap.xml` and `/robots.txt`, built from the list of pre-rendered pages,
 *  - static assets (hashed files are cached for a year).
 * Anything else gets the pre-rendered 404 page with status 404.
 *
 * Pages are built without knowing the domain: `__SITE_ORIGIN__` and `__SITE_WA_LINK__` in the
 * HTML are filled in here (PUBLIC_URL / SITE_WHATSAPP), so moving to a domain is an env change.
 */

/** Client-rendered apps: everything under these first path segments. */
const APP_PREFIXES = ['login', 'chat', 'k', 'd', 'dash', 'admin'];
/** Pre-rendered pages that are not for search engines. */
const NOT_IN_SITEMAP = new Set(['/404']);

export function siteMiddleware(dist: string) {
  const log = new Logger('Site');
  const browser = join(dist, 'browser');
  if (!existsSync(join(browser, 'index.csr.html')) && !existsSync(join(browser, 'index.html'))) {
    log.warn(`No web build at ${browser} — run "npm run build"`);
  }
  const htmlCache = new Map<string, { raw: string; mtime: number }>();

  const readHtml = (file: string) => {
    const mtime = statSync(file).mtimeMs;
    const hit = htmlCache.get(file);
    if (hit && hit.mtime === mtime) return hit.raw;
    const raw = readFileSync(file, 'utf8');
    htmlCache.set(file, { raw, mtime });
    return raw;
  };

  const prerendered = (): string[] => {
    const f = join(dist, 'prerendered-routes.json');
    if (!existsSync(f)) return [];
    try {
      const j = JSON.parse(readFileSync(f, 'utf8'));
      return Object.keys(j.routes ?? j).map((r) => (r.startsWith('/') ? r : `/${r}`));
    } catch {
      return [];
    }
  };

  const sendHtml = (req: Request, res: Response, file: string, status = 200, noindex = false) => {
    const o = siteOrigin(req);
    const html = readHtml(file)
      .replace(/__SITE_ORIGIN__/g, o)
      .replace(/__SITE_WA_LINK__/g, waLink());
    res.status(status);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    if (noindex) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.send(html);
  };

  return (req: Request, res: Response, next: NextFunction) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || req.path.startsWith('/api/') || req.path === '/api') return next();
    let path: string;
    try {
      path = decodeURIComponent(req.path);
    } catch {
      return res.status(400).end();
    }
    setSecurityHeaders(res);

    if (path === '/robots.txt') {
      const o = siteOrigin(req);
      res.type('text/plain').setHeader('Cache-Control', 'public, max-age=3600');
      return res.send(
        [
          'User-agent: *',
          'Allow: /',
          ...['/admin', '/chat', '/login', '/dash', '/d/', '/k/', '/api/'].map((p) => `Disallow: ${p}`),
          '',
          `Sitemap: ${o}/sitemap.xml`,
          '',
        ].join('\n'),
      );
    }
    if (path === '/sitemap.xml') {
      const o = siteOrigin(req);
      const built = existsSync(join(dist, 'prerendered-routes.json')) ? statSync(join(dist, 'prerendered-routes.json')).mtime : new Date();
      const lastmod = built.toISOString().slice(0, 10);
      const urls = prerendered()
        .filter((r) => !NOT_IN_SITEMAP.has(r))
        .sort((a, b) => (a === '/' ? -1 : b === '/' ? 1 : a.localeCompare(b)))
        .map((r) => {
          const pr =
            r === '/' ? '1.0' : /^\/(features|pricing|for\/)/.test(r) ? '0.9' : r.startsWith('/blog/') ? '0.7' : /^\/(privacy|terms)$/.test(r) ? '0.3' : '0.8';
          return `  <url><loc>${o}${r === '/' ? '/' : r}</loc><lastmod>${lastmod}</lastmod><priority>${pr}</priority></url>`;
        });
      res.type('application/xml').setHeader('Cache-Control', 'public, max-age=3600');
      return res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`);
    }

    // Static files.
    const rel = normalize(path).replace(/^([/\\])+/, '');
    const file = join(browser, rel);
    if (!file.startsWith(browser + sep) && file !== browser) return res.status(400).end();
    // Up to 11 letters so site.webmanifest counts as a file, not a page.
    const isAsset = /\.[a-z0-9]{2,11}$/i.test(path);
    if (isAsset) {
      if (!existsSync(file) || !statSync(file).isFile()) return res.status(404).type('text/plain').send('Not found');
      const hashed = /^(chunk|main|polyfills|styles|worker)-[\w-]{8,}\.(js|mjs|css)$/.test(rel) || /^media\//.test(rel);
      res.setHeader('Cache-Control', hashed ? 'public, max-age=31536000, immutable' : 'public, max-age=3600');
      return res.sendFile(file, { dotfiles: 'deny' });
    }

    // One URL per page: "/features/" → "/features".
    if (path.length > 1 && path.endsWith('/')) {
      const q = req.originalUrl.slice(req.path.length);
      return res.redirect(301, path.replace(/\/+$/, '') + q);
    }

    // Pre-rendered website page.
    const page = path === '/' ? join(browser, 'index.html') : join(browser, rel, 'index.html');
    if (existsSync(page)) return sendHtml(req, res, page);

    // Apps behind a login: the client shell, kept out of search results.
    const first = path.split('/')[1] ?? '';
    const shell = join(browser, 'index.csr.html');
    if (APP_PREFIXES.includes(first) && existsSync(shell)) return sendHtml(req, res, shell, 200, true);

    const notFound = join(browser, '404', 'index.html');
    if (existsSync(notFound)) return sendHtml(req, res, notFound, 404, true);
    if (existsSync(shell)) return sendHtml(req, res, shell, 404, true);
    return res.status(404).type('text/plain').send('Not found');
  };
}

/** Canonical origin for links in pages: PUBLIC_URL (the real domain), else the request's own. */
export function siteOrigin(req: Request): string {
  if (config.publicUrl) return config.publicUrl;
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? 'localhost');
  const proto = String(req.headers['x-forwarded-proto'] ?? (req.secure ? 'https' : 'http')).split(',')[0];
  return `${proto}://${host}`;
}

/** "Chat on WhatsApp" target: OCTO's WhatsApp number (SITE_WHATSAPP), else the contact page. */
export function waLink(): string {
  const n = (config.siteWhatsapp ?? '').replace(/\D/g, '');
  if (n.length < 10) return '/contact';
  const num = n.length === 10 ? `91${n}` : n;
  return `https://wa.me/${num}?text=${encodeURIComponent('Hi OCTO, I want a demo for my construction sites.')}`;
}

function setSecurityHeaders(res: Response) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
}
