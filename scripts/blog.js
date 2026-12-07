// Vite plugin for the unlisted /blog section.
//
// Every `src/blog/posts/<slug>.mdx` becomes a static page at `/blog/<slug>/`,
// and `/blog/` lists every post by title, newest first. MDX is compiled and
// rendered to plain HTML at build time (no client-side JS), so the pages work
// on any static host. In dev, pages are rendered on request and the browser
// reloads when a post changes.
//
// Post frontmatter:
//   title: string   (required)
//   date:  YYYY-MM-DD (used for sorting and shown on the post)
//   draft: true     (optional — hides the post from the build and the index)

import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { evaluate } from '@mdx-js/mdx';
import remarkFrontmatter from 'remark-frontmatter';
import remarkMdxFrontmatter from 'remark-mdx-frontmatter';
import remarkGfm from 'remark-gfm';
import * as runtime from 'react/jsx-runtime';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const POSTS_DIR = path.resolve(import.meta.dirname, '../src/blog/posts');

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function loadPost(file) {
  const slug = path.basename(file, '.mdx');
  const source = await fs.readFile(path.join(POSTS_DIR, file), 'utf8');
  const mod = await evaluate(source, {
    ...runtime,
    baseUrl: pathToFileURL(path.join(POSTS_DIR, file)),
    remarkPlugins: [remarkFrontmatter, remarkMdxFrontmatter, remarkGfm],
  });
  const fm = mod.frontmatter ?? {};
  if (!fm.title) throw new Error(`[blog] ${file} is missing a "title" in its frontmatter`);
  const date = fm.date ? new Date(fm.date) : null;
  return {
    slug,
    title: String(fm.title),
    date: date && !isNaN(date) ? date : null,
    draft: fm.draft === true,
    html: renderToStaticMarkup(createElement(mod.default)),
  };
}

async function loadPosts({ includeDrafts }) {
  let files = [];
  try {
    files = (await fs.readdir(POSTS_DIR)).filter((f) => f.endsWith('.mdx'));
  } catch {
    /* no posts directory yet */
  }
  const posts = await Promise.all(files.map(loadPost));
  return posts
    .filter((p) => includeDrafts || !p.draft)
    .sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));
}

const formatDate = (d) =>
  d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

function layout({ title, body }) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(title)}</title>
    <link rel="icon" href="/logo/Ianlogo.ico" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=B612+Mono:ital,wght@0,400;0,700;1,400;1,700&family=Gabarito:wght@400..900&display=swap"
      rel="stylesheet"
    />
    <script>
      (function () {
        try {
          document.documentElement.dataset.theme = localStorage.getItem("theme") || "light";
        } catch (e) {
          document.documentElement.dataset.theme = "light";
        }
      })();
    </script>
    <link rel="stylesheet" href="/style.css" />
  </head>
  <body class="blog-page">
    <button class="theme-toggle" type="button" aria-label="Toggle dark mode" title="Toggle theme">
      <span class="opt opt-light">light</span><span class="sep" aria-hidden="true">/</span><span class="opt opt-dark">dark</span>
    </button>
    <main class="blog">
${body}
    </main>
    <script>
      document.querySelector(".theme-toggle").addEventListener("click", function () {
        var root = document.documentElement;
        var next = root.dataset.theme === "dark" ? "light" : "dark";
        root.dataset.theme = next;
        try { localStorage.setItem("theme", next); } catch (e) {}
      });
    </script>
  </body>
</html>
`;
}

function renderIndex(posts) {
  const items = posts.length
    ? posts
        .map((p) => {
          const draft = p.draft ? '<span class="blog-draft">draft</span>' : '';
          return `        <li><a href="/blog/${p.slug}/">${escapeHtml(p.title)}</a>${draft}</li>`;
        })
        .join('\n')
    : '        <li class="blog-empty">nothing here yet</li>';
  return layout({
    title: 'Blog | Ian Leung',
    body: `      <h1 class="title">blog</h1>
      <ul class="blog-list">
${items}
      </ul>`,
  });
}

function renderPost(post) {
  const date = post.date
    ? `\n        <time datetime="${post.date.toISOString().slice(0, 10)}">${formatDate(post.date)}</time>`
    : '';
  return layout({
    title: `${post.title} | Ian Leung`,
    body: `      <a class="blog-back" href="/blog/">&larr; blog</a>
      <article class="blog-post">
        <header>
        <h1 class="title">${escapeHtml(post.title)}</h1>${date}
        </header>
        ${post.html}
      </article>`,
  });
}

export default function blog() {
  return {
    name: 'blog',

    configureServer(server) {
      server.watcher.add(POSTS_DIR);
      const reload = (file) => {
        if (file.startsWith(POSTS_DIR)) server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('change', reload);
      server.watcher.on('add', reload);
      server.watcher.on('unlink', reload);

      server.middlewares.use(async (req, res, next) => {
        const url = (req.url ?? '').split('?')[0];
        const match = url.match(/^\/blog(?:\/([\w-]+))?\/?$/);
        if (!match) return next();
        try {
          // Drafts are visible in dev so you can preview them.
          const posts = await loadPosts({ includeDrafts: true });
          const slug = match[1];
          let html;
          if (!slug) html = renderIndex(posts);
          else {
            const post = posts.find((p) => p.slug === slug);
            if (!post) return next();
            html = renderPost(post);
          }
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(html);
        } catch (err) {
          next(err);
        }
      });
    },

    async generateBundle() {
      const posts = await loadPosts({ includeDrafts: false });
      this.emitFile({ type: 'asset', fileName: 'blog/index.html', source: renderIndex(posts) });
      for (const post of posts) {
        this.emitFile({ type: 'asset', fileName: `blog/${post.slug}/index.html`, source: renderPost(post) });
      }
    },
  };
}
