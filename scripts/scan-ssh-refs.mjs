import fs from 'node:fs';
import path from 'node:path';

const roots = process.argv.slice(2);
const skip = new Set(['node_modules', '.git', '.nuxt', '.output', 'dist', '.venv', 'vendor']);
const re = /(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})|\.pem\b|HostName|ssh -i|scp -i|rsync/i;
const out = [];

function walk(d, root) {
  let es;
  try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
  for (const e of es) {
    if (skip.has(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) { walk(p, root); continue; }
    if (!/\.(md|mjs|js|cjs|ts|json|yml|yaml|sh|ps1|env|txt|toml|conf|cfg)$/.test(e.name)) continue;
    let s = '';
    try { s = fs.readFileSync(p, 'utf8').slice(0, 200000); } catch { continue; }
    s.split(/\r?\n/).forEach((l, i) => {
      if (!re.test(l)) return;
      if (l.includes('127.0.0.1') || l.includes('localhost') || l.includes('0.0.0.0')) return;
      out.push(p.replace(root, '') + ':' + (i + 1) + ': ' + l.trim().slice(0, 150));
    });
  }
}

for (const r of roots) walk(r, r);
console.log(out.slice(0, 80).join('\n'));
console.log('HITS=' + out.length);
