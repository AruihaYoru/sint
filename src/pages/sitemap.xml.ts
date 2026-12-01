import type { APIRoute } from 'astro';

interface SpecSummary {
  slug: string;
  visibility?: 'public' | 'members';
  updatedAt?: string;
  createdAt?: string;
  publishedDate?: string;
}

export const GET: APIRoute = async () => {
  const siteUrl = 'https://sint-org.com';
  const today = new Date().toISOString().split('T')[0];

  // 1. src/pages ディレクトリ内のすべての静的 .astro ページを取得
  const pages = import.meta.glob('./**/*.astro');
  
  const staticUrls = Object.keys(pages)
    .map((path) => {
      let cleanPath = path
        .replace(/^\.\//, '/')
        .replace(/\.astro$/, '')
        .replace(/\/index$/, '/');
      
      // 除外条件（404、API、エディタ、動的テンプレート単体、パラメータ付き）
      if (
        cleanPath === '/404' || 
        cleanPath.startsWith('/api') || 
        cleanPath.startsWith('/editor') || 
        cleanPath === '/docs/view' || 
        cleanPath.includes('[')
      ) {
        return null;
      }
      return cleanPath;
    })
    .filter((path): path is string => path !== null);

  // 2. API (Vercel) から公開 Docs の一覧を取得
  const apiBase = (typeof import.meta !== 'undefined' && import.meta.env?.PUBLIC_API_URL)
    ? import.meta.env.PUBLIC_API_URL.replace(/\/api\/?$/, '').replace(/\/$/, '')
    : 'https://api.sint-org.com';

  const docEntries: { url: string; lastmod: string; changefreq: string; priority: string }[] = [];

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(`${apiBase}/api/specs`, { signal: controller.signal });
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      const specs: SpecSummary[] = data.specs || [];

      specs.forEach((s) => {
        // 非公開・メンバー限定記事は除外
        if (s.visibility === 'members') return;
        if (!s.slug) return;

        let lastmod = today;
        if (s.updatedAt) {
          lastmod = s.updatedAt.split('T')[0];
        } else if (s.createdAt) {
          lastmod = s.createdAt.split('T')[0];
        } else if (s.publishedDate) {
          lastmod = s.publishedDate.replace(/\./g, '-');
        }

        docEntries.push({
          url: `/docs/view?id=${encodeURIComponent(s.slug)}`,
          lastmod,
          changefreq: 'weekly',
          priority: '0.8',
        });
      });
    }
  } catch (err) {
    console.warn('[sitemap.xml] Failed to fetch remote specs, skipping dynamic entries:', err);
  }

  // 3. 静的ページのエントリ構築
  const staticEntries = staticUrls.map((url) => ({
    url: url === '/' ? '' : url,
    lastmod: today,
    changefreq: url === '/' ? 'daily' : 'weekly',
    priority: url === '/' ? '1.0' : '0.8',
  }));

  // 全エントリの統合
  const allEntries = [...staticEntries, ...docEntries];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${allEntries
  .map((e) => `  <url>
    <loc>${siteUrl}${e.url}</loc>
    <lastmod>${e.lastmod}</lastmod>
    <changefreq>${e.changefreq}</changefreq>
    <priority>${e.priority}</priority>
  </url>`)
  .join('\n')}
</urlset>`;

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
};
