const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const cargoBin = path.join(os.homedir(), '.cargo', 'bin');
const env = {
  ...process.env,
  PATH: [fs.existsSync(cargoBin) ? cargoBin : '', process.env.PATH || ''].filter(Boolean).join(path.delimiter),
};

const root = path.resolve(__dirname, '..');
const res = spawnSync(
  'cargo',
  ['build', '--manifest-path', 'native/Cargo.toml', '-p', 'maglev-node', '--release'],
  { cwd: root, env, stdio: 'inherit', shell: process.platform === 'win32' },
);

if (res.status !== 0) {
  process.exit(res.status ?? 1);
}

require('./copy-native.js');
