import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

// Vercel Web Analytics for the hosted catalog: page views only, no custom
// events. The tags are added to the composed site's built pages, never to a
// project's source, so source archives and standalone copies carry no
// tracking. Every path is first-party and root-relative, so a fork never
// reports to this site: on Vercel it reports to its own project once Web
// Analytics is enabled there, and anywhere else the script request just fails.
const marker = 'data-opencartel-analytics';
const defaultScript = '/_vercel/insights/script.js';
const localPath = /^\/(?!\/)[\w./-]+$/; // Root-relative only: no host, no protocol-relative path.
const attribute = (value) => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// On by default in Vercel builds. OPENCARTEL_ANALYTICS=1 forces it on for a
// local check of the composed build; OPENCARTEL_ANALYTICS=0 turns it off.
export function analyticsEnabled(environment = process.env) {
  if (environment.OPENCARTEL_ANALYTICS === '0') return false;
  return environment.OPENCARTEL_ANALYTICS === '1' || environment.VERCEL === '1';
}

// Vercel can pass its generated script and endpoint paths to the build (the
// "dynamic configuration" that @vercel/analytics reads). Use them when they
// are present and same-origin; otherwise use the fixed path that Vercel also
// serves, which is the package's own default.
export function analyticsSnippet(environment = process.env) {
  let configured = {};
  try {
    const source = environment.VERCEL_OBSERVABILITY_CLIENT_CONFIG || environment.VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG;
    configured = (source && JSON.parse(source)?.analytics) || {};
  } catch { /* Fall back to the fixed path. */ }
  const local = (value) => (typeof value === 'string' && localPath.test(value) ? value : undefined);
  const script = local(configured.scriptSrc);
  const attributes = [`defer src="${attribute(script || defaultScript)}"`];
  if (script) {
    for (const [name, key] of [['data-view-endpoint', 'viewEndpoint'], ['data-event-endpoint', 'eventEndpoint'], ['data-session-endpoint', 'sessionEndpoint']]) {
      if (local(configured[key])) attributes.push(`${name}="${attribute(configured[key])}"`);
    }
  }
  return {
    configured: Boolean(script),
    html: `<script ${marker}>window.va=window.va||function(){(window.vaq=window.vaq||[]).push(arguments)};</script><script ${attributes.join(' ')}></script>`,
  };
}

async function* htmlFiles(directory) {
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) yield* htmlFiles(file);
    else if (entry.isFile() && entry.name.endsWith('.html')) yield file;
  }
}

// Find where the tags go without being fooled by a closing tag that only
// appears as text inside a script, a style sheet or a comment.
function insertionPoint(html) {
  const blank = (match) => ' '.repeat(match.length);
  const markup = html
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, blank);
  // Some pages leave out the optional <head> and <body> tags, so fall back to
  // the end of the document. A file with none of these is not a page.
  return [/<\/head\s*>/i, /<\/body\s*>/i, /<\/html\s*>/i]
    .map((tag) => markup.search(tag)).find((index) => index !== -1);
}

// Built pages are UTF-8, as Vite writes them.
export async function addAnalytics(directory, environment = process.env) {
  const { html: snippet, configured } = analyticsSnippet(environment);
  const added = [];
  const present = [];
  const skipped = [];
  for await (const file of htmlFiles(directory)) {
    const relative = path.relative(directory, file).split(path.sep).join('/');
    const html = await readFile(file, 'utf8');
    if (html.includes(marker)) { present.push(relative); continue; }
    const at = insertionPoint(html);
    if (at === undefined) { skipped.push(relative); continue; }
    await writeFile(file, `${html.slice(0, at)}${snippet}${html.slice(at)}`);
    added.push(relative);
  }
  return { added, present, skipped, configured };
}
