import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig, type ViteUserConfig as UserConfig } from 'vitest/config';
import preact from '@preact/preset-vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Three build targets from one codebase (see docs/PLAN.md, Architecture):
//   web      dist/web/          the hosted app at /budget-planner/
//   offline  dist/offline/budget.html  one self-contained file for Etsy, no sync
//   premium  dist/premium/premium.js   the sync module, served by the decision-tools Worker
export const WEB_BASE = '/budget-planner/';

/**
 * The site's fonts (decision-tools DESIGN.md), loaded the same way as its other pages. Only the
 * hosted app gets them: the offline file must make no network requests, so it uses system fonts.
 */
function siteFonts(): Plugin {
  const href =
    'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,700;12..96,800&family=Hanken+Grotesk:wght@400;500;600;700&display=swap';
  return {
    name: 'site-fonts',
    transformIndexHtml: () => [
      {
        tag: 'link',
        attrs: { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        injectTo: 'head',
      },
      {
        tag: 'link',
        attrs: { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        injectTo: 'head',
      },
      { tag: 'link', attrs: { rel: 'stylesheet', href }, injectTo: 'head' },
    ],
  };
}

/**
 * What makes the hosted app installable and able to open offline: the manifest, the icons and a
 * service worker listing this build's files. Never part of the offline file.
 */
function installable(): Plugin {
  const link = (rel: string, href: string) => ({
    tag: 'link',
    attrs: { rel, href: `${WEB_BASE}${href}` },
    injectTo: 'head' as const,
  });
  return {
    name: 'installable',
    transformIndexHtml: () => [
      link('manifest', 'manifest.webmanifest'),
      link('icon', 'icons/icon-192.png'),
      link('apple-touch-icon', 'icons/apple-touch-icon.png'),
    ],
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const publicFiles = [
          'manifest.webmanifest',
          ...readdirSync('public/icons').map((name) => `icons/${name}`),
        ].sort();
        // The page comes first. It's listed by its folder, because the host redirects index.html.
        const built = Object.keys(bundle)
          .filter((name) => name !== 'index.html')
          .sort();
        const files = [WEB_BASE, ...[...built, ...publicFiles].map((f) => `${WEB_BASE}${f}`)];
        const worker = readFileSync('src/pwa/sw.js', 'utf8');
        const hash = createHash('sha256').update(worker);
        for (const name of built) {
          const item = bundle[name]!;
          hash.update(name).update(item.type === 'chunk' ? item.code : item.source);
        }
        for (const name of publicFiles) hash.update(readFileSync(`public/${name}`));
        const page = bundle['index.html'];
        if (page?.type === 'asset') hash.update(page.source);
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: worker
            .replace('__VERSION__', hash.digest('hex').slice(0, 12))
            .replace('__FILES__', JSON.stringify(files)),
        });
      },
    },
  };
}

export default defineConfig(({ mode }): UserConfig => {
  if (mode === 'premium') {
    return {
      publicDir: false,
      build: {
        outDir: 'dist/premium',
        emptyOutDir: true,
        lib: {
          entry: 'src/sync/index.ts',
          formats: ['es'],
          fileName: () => 'premium.js',
        },
      },
    };
  }

  if (mode === 'offline') {
    return {
      base: './',
      publicDir: false,
      plugins: [
        preact(),
        viteSingleFile(),
        {
          name: 'rename-offline-html',
          enforce: 'post',
          generateBundle(_options, bundle) {
            const page = bundle['index.html'];
            if (page) {
              page.fileName = 'budget.html';
            }
          },
        },
      ],
      build: { outDir: 'dist/offline', emptyOutDir: true },
    };
  }

  if (mode === 'harness') {
    // Test pages for Playwright and for looking at by hand. Never published.
    return {
      base: WEB_BASE,
      publicDir: false,
      plugins: [preact()],
      build: {
        outDir: 'dist/harness',
        emptyOutDir: true,
        rollupOptions: { input: { storage: 'dev/storage-harness.html' } },
      },
    };
  }

  // web, development and test
  return {
    base: WEB_BASE,
    plugins: [preact(), siteFonts(), installable()],
    build: { outDir: 'dist/web', emptyOutDir: true },
    test: {
      include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'scripts/**/*.test.mjs'],
      environment: 'node',
      coverage: {
        provider: 'v8',
        include: ['src/domain/**'],
        exclude: ['src/**/*.test.ts', 'src/domain/__fixtures__/**', 'src/domain/index.ts'],
        // CLAUDE.md: src/domain is fully unit-tested.
        thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 },
      },
    },
  };
});
