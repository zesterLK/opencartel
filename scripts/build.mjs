import { access, cp } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'vite';
import { getProjects, root, runNpm } from './projects.mjs';
import { writeDownloads } from './downloads.mjs';
import { addAnalytics, analyticsEnabled } from './analytics.mjs';

await build({ configFile: path.join(root, 'vite.config.mjs') });
for (const project of await getProjects()) {
  console.log(`\nBuilding ${project.slug} at ${project.base}…`);
  await runNpm(project.directory, ['run', 'build', '--', `--base=${project.base}`], {
    VITE_OPENCARTEL_COMPOSED: '1',
  });
  const output = path.join(project.directory, 'dist');
  await access(path.join(output, 'index.html'));
  await cp(output, path.join(root, 'dist', project.slug), { recursive: true });
}
await writeDownloads(path.join(root, 'dist', 'downloads'));
if (analyticsEnabled()) {
  const { added, present, skipped, configured } = await addAnalytics(path.join(root, 'dist'));
  console.log(`\nWeb Analytics: added to ${added.length} page(s) using ${configured ? "Vercel's configured" : 'the default'} script path.`);
  if (present.length) console.log(`Web Analytics: already on ${present.length} page(s).`);
  for (const page of skipped) console.warn(`Web Analytics: skipped ${page} (no closing head, body or html tag).`);
}
console.log('\nComposed site is ready in dist/. Use npm run preview to inspect it locally.');
