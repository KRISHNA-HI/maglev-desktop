const fs = require('node:fs');
const path = require('node:path');

const releaseDir = path.resolve(__dirname, '..', 'native', 'target', 'release');
const outDir = path.resolve(__dirname, '..', 'native', 'maglev-node');

const candidates = ['maglev_node.dll', 'libmaglev_node.dylib', 'libmaglev_node.so'];
const found = candidates.find((name) => fs.existsSync(path.join(releaseDir, name)));

if (!found) {
  console.error('No compiled maglev-node binary found in', releaseDir);
  process.exit(1);
}

const src = path.join(releaseDir, found);
const dst = path.join(outDir, 'maglev_node.node');
fs.copyFileSync(src, dst);
console.log(`Copied ${src} -> ${dst}`);
