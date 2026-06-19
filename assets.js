import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const ASSET_RESOURCE_TYPES = new Set(['image', 'font', 'media']);
const ASSET_EXT_RE =
  /\.(png|jpe?g|gif|webp|avif|svg|ico|bmp|woff2?|ttf|otf|eot|mp4|webm|ogg|mp3|wav)(\?|$)/i;

// Turn an absolute URL into a stable, filesystem-safe relative path.
function localRelPath(absUrl) {
  const u = new URL(absUrl);
  let p = u.pathname;
  if (!p || p.endsWith('/')) p += 'index';

  let rel = (u.hostname + p)
    .replace(/\\/g, '/')
    .replace(/[^a-zA-Z0-9._/-]/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^\/+/, '');

  // Disambiguate query-string variants by hashing the query into the filename.
  if (u.search) {
    const h = crypto.createHash('md5').update(u.search).digest('hex').slice(0, 6);
    const slash = rel.lastIndexOf('/');
    const dot = rel.lastIndexOf('.');
    rel = dot > slash ? `${rel.slice(0, dot)}.${h}${rel.slice(dot)}` : `${rel}.${h}`;
  }
  return rel;
}

/**
 * Save every downloadable asset under <outDir>/public/assets and return a map
 * of absoluteUrl -> served path (e.g. "/assets/host/img/logo.png").
 */
export function buildAssets(assets, outDir) {
  const rewriteMap = new Map();
  const assetsDir = path.join(outDir, 'public', 'assets');

  for (const [absUrl, asset] of assets) {
    const isAsset =
      ASSET_RESOURCE_TYPES.has(asset.resourceType) || ASSET_EXT_RE.test(absUrl);
    if (!isAsset || !asset.buffer || asset.buffer.length === 0) continue;

    const rel = localRelPath(absUrl);
    const dest = path.join(assetsDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, asset.buffer);
    rewriteMap.set(absUrl, '/assets/' + rel);
  }

  return rewriteMap;
}
