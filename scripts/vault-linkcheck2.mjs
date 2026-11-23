#!/usr/bin/env node
// vault-linkcheck2.mjs — 全库 wiki 双链零断链校验（显式 UTF-8，v2）
// 用法: node vault-linkcheck2.mjs "E:\Vault\ltl"
//
// 与 v1 的差异（修假阳性）：
//   1. 剥掉 YAML frontmatter（title/aliases 里的 [[ 不是链接）
//   2. 剥掉围栏代码块、Obsidian 注释、双反引号内联代码、单反引号内联代码
//   3. 跳过模板占位符目标（<上游知识> 之类尖括号、以及字面量「笔记名」）
// 判定：目标 trim 后去 .md，命中全库 basename 或相对路径即 OK，否则 BROKEN。
import fs from 'node:fs';
import path from 'node:path';

const root = process.argv[2] || 'E:\\Vault\\ltl';
const SKIP_DIRS = new Set(['.obsidian', '.trash', 'node_modules', '.git']);

function walk(dir, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    process.stdout.write('WARN: cannot read dir ' + dir + ' :: ' + e.message + '\n');
    return out;
  }
  for (const ent of entries) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (!SKIP_DIRS.has(ent.name)) walk(p, out);
    } else if (ent.isFile() && ent.name.toLowerCase().endsWith('.md')) {
      out.push(p);
    }
  }
  return out;
}

function blank(s) {
  return s.replace(/[^\n]/g, ' ');
}

function stripFrontmatter(text) {
  if (!text.startsWith('---')) return text;
  const m = text.match(/^---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n/);
  return m ? blank(m[0]) + text.slice(m[0].length) : text;
}

function mask(text) {
  return stripFrontmatter(text)
    .replace(/^[ \t]*```[\s\S]*?^[ \t]*```[ \t]*$/gm, blank)
    .replace(/^[ \t]*~~~[\s\S]*?^[ \t]*~~~[ \t]*$/gm, blank)
    .replace(/%%[\s\S]*?%%/g, blank)
    .replace(/``[^`\n]*``/g, blank)
    .replace(/`[^`\n]*`/g, blank);
}

const files = walk(root, []);
const basenames = new Set();
const relpaths = new Set();
for (const f of files) {
  basenames.add(path.basename(f, path.extname(f)));
  relpaths.add(path.relative(root, f).split(path.sep).join('/'));
}

const LINK_RE = /\[\[([^\]|#]+)([^\]|]*)/g;
const PLACEHOLDER_RE = /^<.*>$/;

let totalLinks = 0;
const broken = [];

for (const f of files) {
  let text;
  try {
    text = fs.readFileSync(f, 'utf8');
  } catch (e) {
    process.stdout.write('WARN: cannot read file ' + f + ' :: ' + e.message + '\n');
    continue;
  }
  const body = mask(text);
  let m;
  LINK_RE.lastIndex = 0;
  while ((m = LINK_RE.exec(body)) !== null) {
    const head = (m[1] || '').trim();
    const rest = (m[2] || '').trim();
    if (!head && !rest) continue;
    const cands = [];
    if (head) cands.push(head.replace(/\.md$/i, '').trim());
    const full = (head + rest).replace(/\.md$/i, '').trim();
    if (full) cands.push(full);
    const usable = cands.filter((c) => c && !PLACEHOLDER_RE.test(c) && c !== '笔记名');
    if (usable.length === 0) continue;
    totalLinks++;
    const ok = usable.some((c) => {
      const norm = c.split('\\').join('/');
      return basenames.has(norm) || relpaths.has(norm + '.md') || relpaths.has(norm);
    });
    if (!ok) {
      broken.push('BROKEN: ' + path.relative(root, f).split(path.sep).join('/') + ' -> ' + usable[0]);
    }
  }
}

process.stdout.write(
  'TOTAL_FILES=' + files.length + ' TOTAL_LINKS=' + totalLinks + ' BROKEN=' + broken.length + '\n'
);
for (const line of broken) process.stdout.write(line + '\n');
