#!/usr/bin/env node
// vault-linkcheck.mjs — 全库 wiki 双链零断链校验（显式 UTF-8）
// 用法: node vault-linkcheck.mjs <vaultRoot>
//
// 判定规则（按规格）：wiki 链接目标 trim 后去掉 .md 后缀，能在全库 basename 集合命中即 OK，否则 BROKEN。
// 预处理：剥掉围栏代码块、内联代码、Obsidian 注释——否则 `x[[1]]`、`awk '[[...]]'` 这类代码片段会被
//         正则误当成双链，产生大量假阳性。
import fs from 'node:fs';
import path from 'node:path';

const root = process.argv[2] || 'E:\\Vault\\ltl';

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
      if (ent.name === '.obsidian' || ent.name === '.trash' || ent.name === 'node_modules' || ent.name === '.git') continue;
      walk(p, out);
    } else if (ent.isFile() && ent.name.toLowerCase().endsWith('.md')) {
      out.push(p);
    }
  }
  return out;
}

// 把不可见区域替换成等长空白，保持行号/偏移稳定
function mask(text) {
  const blank = (s) => s.replace(/[^\n]/g, ' ');
  return text
    .replace(/^(\s*)```[\s\S]*?^\s*```\s*$/gm, blank)   // 围栏代码块
    .replace(/^(\s*)~~~[\s\S]*?^\s*~~~\s*$/gm, blank)
    .replace(/%%[\s\S]*?%%/g, blank)                    // Obsidian 注释
    .replace(/`[^`\n]+`/g, blank);                      // 内联代码
}

const files = walk(root, []);
const basenames = new Set();
const relpaths = new Set();
for (const f of files) {
  const base = path.basename(f, path.extname(f));
  basenames.add(base);
  relpaths.add(path.relative(root, f).replace(/\\/g, '/'));
}

// 主捕获到 # 为止（Obsidian 的标题锚点分隔符）；同时捕获到 | 或 ]] 为止的完整内文，
// 这样文件名自带 # 的笔记（如 C#-GC 与资源释放）不会被误判成断链。
const LINK_RE = /\[\[([^\]|#]+)([^\]|]*)/g;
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
    totalLinks++;
    const cands = [];
    if (head) cands.push(head.replace(/\.md$/i, '').trim());
    const full = (head + rest).replace(/\.md$/i, '').trim();
    if (full) cands.push(full);
    const ok = cands.some((c) => {
      const norm = c.replace(/\\/g, '/');
      return basenames.has(norm) || relpaths.has(norm + '.md') || relpaths.has(norm);
    });
    if (!ok) {
      broken.push('BROKEN: ' + path.relative(root, f).replace(/\\/g, '/') + ' -> ' + (cands[0] || full));
    }
  }
}

process.stdout.write('TOTAL_FILES=' + files.length + ' TOTAL_LINKS=' + totalLinks + ' BROKEN=' + broken.length + '\n');
for (const line of broken) process.stdout.write(line + '\n');
