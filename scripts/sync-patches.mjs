#!/usr/bin/env node
/**
 * SINT Patch Sync Script (Pull from Vercel -> Apply -> Commit -> Push)
 *
 * Vercel API に保存されている未マージパッチを取得し、ローカルファイルへ適用した上で
 * Git コミットおよびリモートリポジトリへの Push を一括実行します。
 *
 * 使い方:
 *   npm run sync-patches
 *   node scripts/sync-patches.mjs --dry-run
 *   node scripts/sync-patches.mjs --no-push
 *   node scripts/sync-patches.mjs --api-url http://localhost:8000
 */

import { execFileSync } from 'child_process';
import path from 'path';
import { applyPatchesFromApi } from './apply-patches.mjs';

const argv = process.argv.slice(2);

function getArgValue(flag) {
  const idx = argv.indexOf(flag);
  if (idx !== -1 && argv[idx + 1]) return argv[idx + 1];
  return null;
}

function runGit(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf-8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

async function reconcileWithGitHub(apiBaseUrl) {
  try {
    const res = await fetch(`${apiBaseUrl.replace(/\/$/, '')}/api/patches/reconcile`, {
      method: 'POST',
    });
    if (res.ok) {
      const data = await res.json();
      console.log(`[Patch Sync] Reconciled against GitHub main: ${data.reconciledCount || 0} patch(es) marked MERGED.`);
    } else {
      console.warn(`[Patch Sync] Reconcile returned HTTP ${res.status}.`);
    }
  } catch (err) {
    console.warn(`[Patch Sync] Failed to reconcile on Vercel: ${err.message}`);
  }
}

async function main() {
  const cwd = process.cwd();
  const dryRun = argv.includes('--dry-run');
  const noPush = argv.includes('--no-push');
  const allowDirty = argv.includes('--allow-dirty');
  const apiUrl = getArgValue('--api-url') || process.env.API_BASE_URL || 'https://api.sint-org.com';
  const branchArg = getArgValue('--branch');
  const token = getArgValue('--token') || process.env.SINT_ADMIN_TOKEN || '';
  const syncSecret = process.env.PATCH_SYNC_SECRET || '';

  // 1. 作業ツリーのクリーン状態チェック
  if (!dryRun && !allowDirty) {
    const dirtyStatus = runGit(['status', '--porcelain'], cwd);
    if (dirtyStatus) {
      console.error('[Patch Sync] Uncommitted local changes detected. Commit/stash them first or pass --allow-dirty:');
      console.error(dirtyStatus);
      process.exit(1);
    }
  }

  // 2. Vercel からパッチを取得して適用
  const result = await applyPatchesFromApi({
    apiBaseUrl: apiUrl,
    activeOnly: true,
    dryRun,
    cwd,
  });

  if (result.modifiedFiles.length === 0) {
    console.log('[Patch Sync] Nothing to commit. Repository is up to date with Vercel patches.');
    return;
  }

  if (dryRun) {
    console.log('[Patch Sync] Dry run completed. No files modified, no git commit/push performed.');
    return;
  }

  // 3. Git 変更確認
  const relFiles = result.modifiedFiles.map(f => path.relative(cwd, f));
  const statusAfter = runGit(['status', '--porcelain', ...relFiles], cwd);
  if (!statusAfter) {
    console.log('[Patch Sync] No effective file diff after applying patches.');
    return;
  }

  console.log('\n[Patch Sync] Diff summary:');
  console.log(runGit(['diff', '--stat', ...relFiles], cwd));

  // 4. Git add & commit
  runGit(['add', ...relFiles], cwd);

  const commitMsg = `chore(patch): sync ${result.appliedPatchIds.length} patch(es) from Vercel`;
  runGit(['commit', '-m', commitMsg], cwd);
  console.log(`[Patch Sync] Committed: "${commitMsg}"`);

  // 5. Git push
  if (noPush) {
    console.log('[Patch Sync] --no-push specified. Skipping git push.');
  } else {
    const currentBranch = branchArg || runGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd);
    console.log(`[Patch Sync] Pushing to origin/${currentBranch}...`);
    execFileSync('git', ['push', 'origin', currentBranch], { cwd, stdio: 'inherit' });
    console.log(`[Patch Sync] Pushed to origin/${currentBranch} successfully.`);
  }

  // 6. GitHub main 上の実ファイルと照合して Vercel 側の該当パッチを MERGED 状態に更新
  if (!noPush) {
    await reconcileWithGitHub(apiUrl);
  }
}

main().catch((err) => {
  console.error('[Patch Sync] Error:', err.message || err);
  process.exit(1);
});
