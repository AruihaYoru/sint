#!/usr/bin/env node
/**
 * SINT Patch Merger Script (CI / Local Build Integration)
 * Vercel API からアクティブなパッチを取得し、リポジトリ内の実ファイル (.astro 等) にマージ適用します。
 * 
 * 使い方:
 *   node scripts/apply-patches.mjs
 *   node scripts/apply-patches.mjs --api-url https://api.sint-org.com
 */

import fs from 'fs';
import path from 'path';

const DEFAULT_API = process.env.CI ? 'https://api.sint-org.com' : 'http://localhost:8000';
const API_BASE_URL = process.env.API_BASE_URL || 
  (process.argv.includes('--api-url') ? process.argv[process.argv.indexOf('--api-url') + 1] : DEFAULT_API);

console.log(`[Patch Merger] Fetching patches from: ${API_BASE_URL}/api/patches`);

async function fetchAllPatches() {
  try {
    const res = await fetch(`${API_BASE_URL}/api/patches`);
    if (!res.ok) {
      console.warn(`[Patch Merger] Failed to fetch patches (status: ${res.status})`);
      return [];
    }
    const data = await res.json();
    return data.patches || [];
  } catch (err) {
    console.warn(`[Patch Merger] Could not connect to API: ${err.message}`);
    return [];
  }
}

function collectAstroFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectAstroFiles(full));
    } else if (entry.name.endsWith('.astro')) {
      results.push(full);
    }
  }
  return results;
}

function resolveFilePaths(targetPath) {
  let clean = targetPath.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (clean === '*' || clean === 'all') {
    return [
      ...collectAstroFiles(path.resolve(process.cwd(), 'src/pages')),
      ...collectAstroFiles(path.resolve(process.cwd(), 'src/components')),
    ];
  }

  // ショートネームマッピング
  const mapping = {
    'index': 'src/pages/index.astro',
    'faq': 'src/pages/faq.astro',
    'apply': 'src/pages/apply.astro',
    'mofumofu': 'src/pages/mofumofu.astro',
    'docs': 'src/pages/docs/index.astro',
    'chronicle': 'src/pages/chronicle.astro',
  };

  if (mapping[clean]) {
    return [path.resolve(process.cwd(), mapping[clean])];
  }

  const normalized = clean.replace(/^src\/pages\//, '').replace(/\.(astro|html)$/, '');
  if (mapping[normalized]) {
    return [path.resolve(process.cwd(), mapping[normalized])];
  }

  const relative = clean.endsWith('.astro') ? clean : `src/pages/${normalized}.astro`;
  return [path.resolve(process.cwd(), relative)];
}

async function run() {
  const rawPatches = await fetchAllPatches();
  if (rawPatches.length === 0) {
    console.log('[Patch Merger] No active patches found to merge.');
    return;
  }

  // 古い順（適用順）に並び替えて順次マージ
  const patches = [...rawPatches].sort(
    (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
  );

  console.log(`[Patch Merger] Found ${patches.length} patch(es). Applying to disk files...`);
  let totalModifications = 0;

  for (const patch of patches) {
    const filePaths = resolveFilePaths(patch.targetPath);
    for (const filePath of filePaths) {
      if (!fs.existsSync(filePath)) {
        console.warn(`[Patch Merger] Skipped (file not found): ${filePath}`);
        continue;
      }

      let content = fs.readFileSync(filePath, 'utf-8');
      let modified = false;

      if (patch.searchReplace && Array.isArray(patch.searchReplace)) {
        for (const rule of patch.searchReplace) {
          if (rule.search && content.includes(rule.search)) {
            content = content.split(rule.search).join(rule.replace);
            modified = true;
            totalModifications++;
            console.log(`[Patch Merger] Applied replacement in ${path.basename(filePath)}: "${rule.search.slice(0, 20)}..." -> "${rule.replace.slice(0, 20)}..."`);
          }
        }
      }

      if (modified) {
        fs.writeFileSync(filePath, content, 'utf-8');
        console.log(`[Patch Merger] Successfully updated: ${filePath}`);
      }
    }
  }

  console.log(`[Patch Merger] Finished merging! Total replacements applied: ${totalModifications}`);
}

run();
