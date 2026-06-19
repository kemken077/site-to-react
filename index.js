#!/usr/bin/env node
import fs from 'fs';
import { scrape } from './scraper.js';
import { buildAssets } from './assets.js';
import { convert } from './htmlToJsx.js';
import { scaffold } from './scaffold.js';

async function main() {
  const [, , url, outArg] = process.argv;
  if (!url) {
    console.error('Usage: node src/index.js <url> [outputDir]');
    process.exit(1);
  }
  const outDir = outArg || 'site-replica';

  console.log(`→ Rendering ${url} ...`);
  const { html, baseUrl, assets } = await scrape(url);
  console.log(`  captured ${assets.size} network resources`);

  fs.mkdirSync(outDir, { recursive: true });

  console.log('→ Localizing assets ...');
  const rewriteMap = buildAssets(assets, outDir);
  console.log(`  saved ${rewriteMap.size} assets to public/assets`);

  console.log('→ Converting HTML to JSX ...');
  const result = convert(html, { baseUrl, assets, rewriteMap });
  console.log(`  inlined ${result.cssSources.length} stylesheet(s)`);

  console.log('→ Scaffolding Vite + React project ...');
  scaffold(outDir, result);

  console.log(
    `\n✓ Done.\n\n  cd ${outDir}\n  npm install\n  npm run dev\n`
  );
}

main().catch((err) => {
  console.error('\n✗ Failed:', err.message);
  process.exit(1);
});
