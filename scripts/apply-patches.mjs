#!/usr/bin/env node
/**
 * SINT Patch Merger Script (CI / Local Build Integration)
 * Vercel API から未マージのアクティブなパッチを取得し、リポジトリ内の実ファイル (.astro 等) にマージ適用します。
 *
 * 使い方:
 *   node scripts/apply-patches.mjs
 *   node scripts/apply-patches.mjs --api-url http://localhost:8000
 *   node scripts/apply-patches.mjs --dry-run
 */

import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const DEFAULT_API = 'https://api.sint-org.com';

function getArgValue(argv, flag) {
  const idx = argv.indexOf(flag);
  if (idx !== -1 && argv[idx + 1]) return argv[idx + 1];
  return null;
}

export async function fetchPatchesFromApi(apiBaseUrl, activeOnly = true) {
  const url = new URL(`${apiBaseUrl.replace(/\/$/, '')}/api/patches`);
  if (activeOnly) {
    url.searchParams.set('activeOnly', '1');
  }
  try {
    const res = await fetch(url.toString());
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    return data.patches || [];
  } catch (err) {
    console.warn(`[Patch Merger] Could not fetch from ${url.toString()}: ${err.message}`);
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

export function resolveFilePaths(targetPath, cwd = process.cwd()) {
  let clean = (targetPath || '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (clean === '*' || clean === 'all') {
    return [
      ...collectAstroFiles(path.resolve(cwd, 'src/pages')),
      ...collectAstroFiles(path.resolve(cwd, 'src/components')),
      ...collectAstroFiles(path.resolve(cwd, 'src/layouts')),
    ];
  }

  const mapping = {
    'index': 'src/pages/index.astro',
    'faq': 'src/pages/faq.astro',
    'apply': 'src/pages/apply.astro',
    'mofumofu': 'src/pages/mofumofu.astro',
    'docs': 'src/pages/docs/index.astro',
    'chronicle': 'src/pages/chronicle.astro',
    'sponsors': 'src/pages/sponsors.astro',
    'layout': 'src/layouts/Layout.astro',
  };

  if (mapping[clean]) {
    return [path.resolve(cwd, mapping[clean])];
  }

  const normalized = clean.replace(/^src\/pages\//, '').replace(/\.(astro|html)$/, '');
  if (mapping[normalized]) {
    return [path.resolve(cwd, mapping[normalized])];
  }

  const relative = clean.endsWith('.astro') ? clean : `src/pages/${normalized}.astro`;
  return [path.resolve(cwd, relative)];
}

/**
 * Vercel API からパッチを取得し、ローカルファイルへ適用する
 */
export async function applyPatchesFromApi(options = {}) {
  const apiBaseUrl = options.apiBaseUrl || process.env.API_BASE_URL || DEFAULT_API;
  const activeOnly = options.activeOnly !== undefined ? options.activeOnly : true;
  const dryRun = Boolean(options.dryRun);
  const cwd = options.cwd || process.cwd();

  console.log(`[Patch Merger] Fetching patches from: ${apiBaseUrl}/api/patches${activeOnly ? '?activeOnly=1' : ''}`);
  const rawPatches = await fetchPatchesFromApi(apiBaseUrl, activeOnly);

  if (rawPatches.length === 0) {
    console.log('[Patch Merger] No pending patches found.');
    return { modifiedFiles: [], appliedPatchIds: [], totalModifications: 0 };
  }

  // 古い順（適用順）に並び替えて順次マージ
  const patches = [...rawPatches].sort(
    (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
  );

  console.log(`[Patch Merger] Found ${patches.length} patch(es).${dryRun ? ' (DRY RUN)' : ''}`);
  let totalModifications = 0;
  const fileContentCache = new Map();
  const modifiedFileSet = new Set();
  const appliedPatchIdSet = new Set();

  for (const patch of patches) {
    const filePaths = resolveFilePaths(patch.targetPath, cwd);
    let patchAppliedToAnyFile = false;

    for (const filePath of filePaths) {
      if (!fs.existsSync(filePath)) {
        continue;
      }

      let content = fileContentCache.has(filePath)
        ? fileContentCache.get(filePath)
        : fs.readFileSync(filePath, 'utf-8');
      let modified = false;

      if (patch.searchReplace && Array.isArray(patch.searchReplace)) {
        for (const rule of patch.searchReplace) {
          if (!rule.search) continue;

          // 二重適用ガード: replace が search を包含し、既に置換済みの場合スキップ
          if (rule.replace && rule.replace.includes(rule.search) && content.includes(rule.replace)) {
            continue;
          }

          if (content.includes(rule.search)) {
            content = content.split(rule.search).join(rule.replace);
            modified = true;
            totalModifications++;
            const rel = path.relative(cwd, filePath);
            console.log(`[Patch Merger] ${dryRun ? '[DRY] ' : ''}${rel}: "${rule.search.slice(0, 24)}" -> "${(rule.replace || '').slice(0, 24)}"`);
          }
        }
      }

      if (modified) {
        patchAppliedToAnyFile = true;
        fileContentCache.set(filePath, content);
        modifiedFileSet.add(filePath);
      }
    }

    if (patchAppliedToAnyFile) {
      appliedPatchIdSet.add(patch.id);
    }
  }

  if (!dryRun) {
    for (const filePath of modifiedFileSet) {
      fs.writeFileSync(filePath, fileContentCache.get(filePath), 'utf-8');
      console.log(`[Patch Merger] Updated: ${path.relative(cwd, filePath)}`);
    }
  }

  console.log(`[Patch Merger] Finished. Files modified: ${modifiedFileSet.size}, replacements: ${totalModifications}`);

  return {
    modifiedFiles: Array.from(modifiedFileSet),
    appliedPatchIds: Array.from(appliedPatchIdSet),
    totalModifications,
  };
}

// CLI 直接実行時
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const apiUrl = getArgValue(argv, '--api-url') || process.env.API_BASE_URL || DEFAULT_API;
  const dryRun = argv.includes('--dry-run');
  const activeOnly = !argv.includes('--all');
  applyPatchesFromApi({ apiBaseUrl: apiUrl, dryRun, activeOnly }).catch((err) => {
    console.error('[Patch Merger] Fatal error:', err);
    process.exit(1);
  });
}
