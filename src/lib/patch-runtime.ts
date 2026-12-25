/**
 * SINT Client-side Patch Runtime
 * Vercel API から保存済み差分（Search & Replace / Diff）を取得し、
 * クライアントのレンダリング時に文言のパッチング・マージングを動的適用します。
 */

import { fetchPatches } from './api';
import type { FilePatch } from './api';

export interface SearchReplaceRule {
  search: string;
  replace: string;
}

export function normalizeCurrentPath(): string {
  if (typeof window === 'undefined') return '';
  let path = window.location.pathname.replace(/\/+$/, '');
  if (!path || path === '') return 'index';
  return path.replace(/^\/+/, '');
}

function isJsonLdScript(node: Node): boolean {
  return (
    node.nodeName === 'SCRIPT' &&
    (node as HTMLScriptElement).type?.toLowerCase() === 'application/ld+json'
  );
}

function getHeadJsonLdScripts(targetDoc: Document): HTMLScriptElement[] {
  if (!targetDoc?.head) return [];
  return Array.from(targetDoc.head.querySelectorAll('script[type="application/ld+json"]'));
}

function isSkippableNode(node: Node): boolean {
  if (
    (node.nodeName === 'SCRIPT' && !isJsonLdScript(node)) ||
    node.nodeName === 'STYLE' ||
    node.nodeName === 'TEXTAREA' ||
    node.nodeName === 'INPUT' ||
    node.nodeName === 'NOSCRIPT'
  ) {
    return true;
  }
  const el = node as HTMLElement;
  if (el.classList && (el.classList.contains('sint-no-patch') || el.classList.contains('sint-patcher-ui'))) {
    return true;
  }
  return false;
}

function collapseWs(str: string): string {
  return str.replace(/\s+/g, ' ').trim();
}

/**
 * テキストノード内を走査して文字列を安全に置換する（完全一致＋空白正規化フォールバック）
 */
function replaceTextInNode(node: Node, search: string, replace: string): number {
  if (!search) return 0;
  let count = 0;

  if (node.nodeType === Node.TEXT_NODE) {
    const val = node.nodeValue || '';
    // 二重適用ガード: replace が search を包含し、既に置換後文字列が含まれている場合はスキップ
    if (replace && replace.includes(search) && val.includes(replace)) {
      return 0;
    }
    if (val.includes(search)) {
      const parts = val.split(search);
      count += parts.length - 1;
      node.nodeValue = parts.join(replace);
    } else {
      const normSearch = collapseWs(search);
      const normVal = collapseWs(val);
      const normReplace = collapseWs(replace);
      if (normReplace && normReplace.includes(normSearch) && normVal.includes(normReplace)) {
        return 0;
      }
      if (normSearch && normVal.includes(normSearch)) {
        // 前後の改行やインデント空白を保持しつつ置換
        const leadingWs = val.match(/^\s*/)?.[0] || '';
        const trailingWs = val.match(/\s*$/)?.[0] || '';
        const replacedNorm = normVal.split(normSearch).join(replace);
        node.nodeValue = leadingWs + replacedNorm + trailingWs;
        count += 1;
      }
    }
  } else {
    if (isSkippableNode(node)) return 0;
    for (let i = 0; i < node.childNodes.length; i++) {
      count += replaceTextInNode(node.childNodes[i], search, replace);
    }
  }
  return count;
}

/**
 * 指定ルート配下で検索文字列が何箇所一致するかカウントする
 */
export function countMatchesInRoot(root: Node, search: string): number {
  if (!search || !root) return 0;
  let count = 0;

  if (root.nodeType === Node.TEXT_NODE) {
    const val = root.nodeValue || '';
    if (val.includes(search)) {
      return val.split(search).length - 1;
    }
    const normSearch = collapseWs(search);
    const normVal = collapseWs(val);
    if (normSearch && normVal.includes(normSearch)) {
      return normVal.split(normSearch).length - 1;
    }
    return 0;
  }

  if (isSkippableNode(root)) return 0;
  for (let i = 0; i < root.childNodes.length; i++) {
    count += countMatchesInRoot(root.childNodes[i], search);
  }
  return count;
}

/**
 * 指定ルート配下で検索文字列を含む親HTMLElement一覧を返す
 */
export function findMatchingElements(root: Node, search: string): HTMLElement[] {
  const results: HTMLElement[] = [];
  if (!search || !root) return results;

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const val = node.nodeValue || '';
      const normSearch = collapseWs(search);
      if (val.includes(search) || (normSearch && collapseWs(val).includes(normSearch))) {
        if (node.parentElement && !results.includes(node.parentElement)) {
          results.push(node.parentElement);
        }
      }
    } else if (!isSkippableNode(node)) {
      for (let i = 0; i < node.childNodes.length; i++) {
        walk(node.childNodes[i]);
      }
    }
  };
  walk(root);
  return results;
}

/**
 * ドキュメント全体（body + head内のJSON-LD）で検索文字列が何箇所一致するかカウントする
 */
export function countMatchesInDocument(targetDoc: Document, search: string): number {
  if (!targetDoc || !search) return 0;
  let count = targetDoc.body ? countMatchesInRoot(targetDoc.body, search) : 0;
  for (const script of getHeadJsonLdScripts(targetDoc)) {
    count += countMatchesInRoot(script, search);
  }
  return count;
}

/**
 * ルール配列を指定ルートDOMに適用して置換箇所数を返す
 */
export function applyRulesToRoot(root: Node, rules: SearchReplaceRule[]): number {
  if (!root || !rules || rules.length === 0) return 0;
  let appliedCount = 0;
  for (const item of rules) {
    if (item.search && item.replace !== undefined) {
      appliedCount += replaceTextInNode(root, item.search, item.replace);
    }
  }
  return appliedCount;
}

/**
 * ルール配列をドキュメント全体（body + head内のJSON-LD）に適用して置換箇所数を返す
 */
export function applyRulesToDocument(targetDoc: Document, rules: SearchReplaceRule[]): number {
  if (!targetDoc || !rules || rules.length === 0) return 0;
  let appliedCount = targetDoc.body ? applyRulesToRoot(targetDoc.body, rules) : 0;
  for (const script of getHeadJsonLdScripts(targetDoc)) {
    appliedCount += applyRulesToRoot(script, rules);
  }
  return appliedCount;
}

/**
 * パッチ一覧を現在のDOMに適用（作成日時の古い順に順次適用）
 */
export function applyPatchesToDOM(patches: FilePatch[], targetDoc: Document = document): number {
  if (!targetDoc?.body || !patches || patches.length === 0) return 0;
  let appliedCount = 0;

  const sorted = [...patches].sort(
    (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
  );

  for (const patch of sorted) {
    if (patch.searchReplace && Array.isArray(patch.searchReplace)) {
      appliedCount += applyRulesToDocument(targetDoc, patch.searchReplace);
    }
  }

  return appliedCount;
}

const PATCH_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const PATCH_CACHE_PREFIX = 'sint_patches_cache_v1:';

function readPatchesCache(key: string): FilePatch[] | null {
  try {
    const raw = sessionStorage.getItem(PATCH_CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { patches: FilePatch[]; expiresAt: number };
    if (!parsed || !Array.isArray(parsed.patches) || Date.now() >= parsed.expiresAt) {
      sessionStorage.removeItem(PATCH_CACHE_PREFIX + key);
      return null;
    }
    return parsed.patches;
  } catch {
    return null;
  }
}

function writePatchesCache(key: string, patches: FilePatch[]): void {
  try {
    sessionStorage.setItem(
      PATCH_CACHE_PREFIX + key,
      JSON.stringify({ patches, expiresAt: Date.now() + PATCH_CACHE_TTL_MS })
    );
  } catch {
    // ignore storage quota errors
  }
}

/**
 * ページロード時に現在のパスに対応するパッチを取得して適用
 */
export async function initPatchRuntime(): Promise<void> {
  if (typeof window === 'undefined') return;

  const params = new URLSearchParams(window.location.search);
  if (params.get('nopatch') === '1') return;

  const currentPath = normalizeCurrentPath();
  // エディタ画面はパッチ置換をスキップ
  if (currentPath.startsWith('editor')) return;

  try {
    let patches = readPatchesCache(currentPath);
    if (patches === null) {
      patches = await fetchPatches(currentPath, true);
      writePatchesCache(currentPath, patches);
    }
    if (patches && patches.length > 0) {
      applyPatchesToDOM(patches);
    }
  } catch (err) {
    console.debug('Patch runtime skipped:', err);
  }
}
