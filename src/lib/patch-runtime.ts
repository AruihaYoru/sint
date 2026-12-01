/**
 * SINT Client-side Patch Runtime
 * Vercel API から保存済み差分（Search & Replace / Diff）を取得し、
 * クライアントのレンダリング時に文言のパッチング・マージングを動的適用します。
 */

import { fetchPatches } from './api';
import type { FilePatch } from './api';

export function normalizeCurrentPath(): string {
  if (typeof window === 'undefined') return '';
  let path = window.location.pathname.replace(/\/$/, '');
  if (!path || path === '') return 'index';
  return path.replace(/^\//, '');
}

/**
 * テキストノード内を走査して文字列を安全に置換する
 */
function replaceTextInNode(node: Node, search: string, replace: string): boolean {
  let modified = false;
  if (node.nodeType === Node.TEXT_NODE) {
    if (node.nodeValue && node.nodeValue.includes(search)) {
      node.nodeValue = node.nodeValue.split(search).join(replace);
      modified = true;
    }
  } else {
    // 編集エディタ内やスクリプトタグ、スタイルタグは置換対象外
    if (node.nodeName === 'SCRIPT' || node.nodeName === 'STYLE' || node.nodeName === 'TEXTAREA' || node.nodeName === 'INPUT') {
      return false;
    }
    const el = node as HTMLElement;
    if (el.classList && el.classList.contains('sint-no-patch')) {
      return false;
    }
    for (let i = 0; i < node.childNodes.length; i++) {
      if (replaceTextInNode(node.childNodes[i], search, replace)) {
        modified = true;
      }
    }
  }
  return modified;
}

/**
 * パッチ一覧を現在のDOMに適用
 */
export function applyPatchesToDOM(patches: FilePatch[]): number {
  if (typeof document === 'undefined' || !patches || patches.length === 0) return 0;
  let appliedCount = 0;

  for (const patch of patches) {
    if (patch.searchReplace && Array.isArray(patch.searchReplace)) {
      for (const item of patch.searchReplace) {
        if (item.search && item.replace !== undefined) {
          if (replaceTextInNode(document.body, item.search, item.replace)) {
            appliedCount++;
          }
        }
      }
    }
  }

  return appliedCount;
}

/**
 * ページロード時に現在のパスに対応するパッチを取得して適用
 */
export async function initPatchRuntime(): Promise<void> {
  if (typeof window === 'undefined') return;

  const currentPath = normalizeCurrentPath();
  // エディタ画面はパッチ置換をスキップ
  if (currentPath.startsWith('editor')) return;

  try {
    // 該当パス、または全体対象のパッチを取得
    const patches = await fetchPatches(currentPath);
    if (patches && patches.length > 0) {
      applyPatchesToDOM(patches);
    }
  } catch (err) {
    console.debug('Patch runtime skipped:', err);
  }
}
