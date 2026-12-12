import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { BRAND } from './site-data';

/**
 * Pages are pre-rendered without knowing the domain; the server fills in `__SITE_ORIGIN__` and
 * `__SITE_WA_LINK__` when it sends the HTML, and copies them into these meta tags so the browser
 * app uses the same values after hydration.
 */
@Injectable({ providedIn: 'root' })
export class SiteConfig {
  private readonly doc = inject(DOCUMENT);

  private meta(name: string, fallback: string): string {
    const v = this.doc.querySelector(`meta[name="${name}"]`)?.getAttribute('content');
    return v && !v.startsWith('__') ? v : fallback;
  }

  get origin(): string {
    return this.meta('octo-origin', '__SITE_ORIGIN__');
  }

  /** "Chat on WhatsApp": wa.me link to OCTO's number, or /contact when none is configured. */
  get waLink(): string {
    return this.meta('octo-wa', '__SITE_WA_LINK__');
  }

  get waIsExternal(): boolean {
    return this.waLink.startsWith('http');
  }
}

export interface PageSeo {
  title: string;
  description: string;
  path: string;
  type?: 'website' | 'article';
  image?: string;
  noindex?: boolean;
  /** schema.org objects for this page (Organization + WebSite are added on every page). */
  jsonLd?: object[];
  published?: string;
}

/** Title, description, canonical, Open Graph / Twitter tags and JSON-LD for a page. */
@Injectable({ providedIn: 'root' })
export class Seo {
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly doc = inject(DOCUMENT);
  private readonly cfg = inject(SiteConfig);

  set(p: PageSeo) {
    const origin = this.cfg.origin;
    const url = `${origin}${p.path === '/' ? '/' : p.path}`;
    const image = `${origin}${p.image ?? '/og.png'}`;
    this.title.setTitle(p.title);
    const tags: [string, string, 'name' | 'property'][] = [
      ['description', p.description, 'name'],
      ['robots', p.noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large', 'name'],
      ['og:type', p.type ?? 'website', 'property'],
      ['og:site_name', BRAND.name, 'property'],
      ['og:locale', 'en_IN', 'property'],
      ['og:title', p.title, 'property'],
      ['og:description', p.description, 'property'],
      ['og:url', url, 'property'],
      ['og:image', image, 'property'],
      ['og:image:width', '1200', 'property'],
      ['og:image:height', '630', 'property'],
      ['og:image:alt', `${BRAND.name} — ${BRAND.tagline}`, 'property'],
      ['twitter:card', 'summary_large_image', 'name'],
      ['twitter:title', p.title, 'name'],
      ['twitter:description', p.description, 'name'],
      ['twitter:image', image, 'name'],
    ];
    if (p.published) tags.push(['article:published_time', p.published, 'property']);
    for (const [key, content, attr] of tags) this.meta.updateTag({ [attr]: key, content } as any);

    let link = this.doc.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) {
      link = this.doc.createElement('link');
      link.setAttribute('rel', 'canonical');
      this.doc.head.appendChild(link);
    }
    link.setAttribute('href', url);

    const graph = [
      {
        '@type': 'Organization',
        '@id': `${origin}/#org`,
        name: BRAND.name,
        legalName: BRAND.legalName,
        url: `${origin}/`,
        logo: `${origin}/icon-512.png`,
        description: BRAND.description,
      },
      { '@type': 'WebSite', '@id': `${origin}/#website`, url: `${origin}/`, name: BRAND.name, inLanguage: 'en-IN', publisher: { '@id': `${origin}/#org` } },
      ...(p.jsonLd ?? []),
    ];
    let script = this.doc.head.querySelector<HTMLScriptElement>('script#octo-ld');
    if (!script) {
      script = this.doc.createElement('script');
      script.id = 'octo-ld';
      script.type = 'application/ld+json';
      this.doc.head.appendChild(script);
    }
    // "<" escaped so text can never close the script tag.
    script.textContent = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c');
  }

  /** Absolute URL for a site path. */
  url(path: string) {
    return `${this.cfg.origin}${path}`;
  }

  breadcrumbs(items: { name: string; path: string }[]) {
    const origin = this.cfg.origin;
    return {
      '@type': 'BreadcrumbList',
      itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: `${origin}${it.path}` })),
    };
  }
}
