export interface Author {
    id: string;
    name: string;
    github?: string;
    role?: string;
    specialties?: string[];
    nationality?: string;
}

// フォールバック用のデフォルト著者データ（オフライン時やAPI通信エラー時用）
export const defaultAuthors: Record<string, Author> = {
    aruihayoru: {
        id: "aruihayoru",
        name: "AruihaYoru",
        github: "https://github.com/aruihayoru",
        role: "It's just A Editor",
        specialties: ["language", "NumberTheory(Novice)", "Study", "Engineering(apprentice)"],
        nationality: "JP"
    },
    ofuneko: {
        id: "ofuneko",
        name: "Ofuneko",
        github: "https://github.com/Ofuneko",
        role: "Researcher",
        specialties: [],
        nationality: "JP"
    },
    okawa: {
        id: "okawa",
        name: "Kohei Okawa",
        github: "https://sint-org.academia.edu/KoheiOkawa",
        role: "Researcher",
        specialties: ["Geometric Number Theory", "Ihara zeta function", "Ramanujan graph"],
        nationality: "JP"
    }
};

export const authors: Record<string, Author> = { ...defaultAuthors };

// SSGビルド時等にAPIから最新の著者リストを取得・同期する関数
export async function loadAuthorsFromApi(): Promise<Record<string, Author>> {
    const apiBase = (typeof import.meta !== 'undefined' && import.meta.env?.PUBLIC_API_URL)
        ? import.meta.env.PUBLIC_API_URL.replace(/\/api\/?$/, '').replace(/\/$/, '')
        : 'https://api.sint-org.com';

    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 3000);
        const res = await fetch(`${apiBase}/api/authors`, { signal: controller.signal });
        clearTimeout(timeoutId);

        if (res.ok) {
            const data = await res.json() as { success: boolean; authors?: any[] };
            if (data.success && Array.isArray(data.authors)) {
                for (const u of data.authors) {
                    const id = (u.username || u.name || '').toLowerCase();
                    if (!id) continue;
                    authors[id] = {
                        id,
                        name: u.name || u.username,
                        github: u.github,
                        role: u.roleTitle || u.role,
                        specialties: u.specialties,
                        nationality: u.nationality
                    };
                }
            }
        }
    } catch (err) {
        // オフライン・ビルド時API未起動時は静的フォールバックを使用
    }

    return authors;
}

// クライアントサイドでのみモジュール読み込み時に非同期同期を実行
if (typeof window !== 'undefined') {
    loadAuthorsFromApi().catch(() => {});
}

export function normalizeAuthorId(idOrAuthor: string | Author | any): string {
    if (!idOrAuthor) return 'unknown';
    if (typeof idOrAuthor === 'object') {
        if (idOrAuthor.id) return normalizeAuthorId(idOrAuthor.id);
        if (idOrAuthor.username) return normalizeAuthorId(idOrAuthor.username);
        if (idOrAuthor.name) return normalizeAuthorId(idOrAuthor.name);
    }
    const raw = String(idOrAuthor).trim();
    if (/aruiha/i.test(raw)) return 'aruihayoru';
    if (/ofuneko/i.test(raw)) return 'ofuneko';
    if (/okawa/i.test(raw)) return 'okawa';

    const lower = raw.toLowerCase();
    if (authors[lower]) return lower;

    // Name match
    for (const [key, a] of Object.entries(authors)) {
        if (a.name.toLowerCase() === lower || a.id.toLowerCase() === lower) {
            return key;
        }
    }

    return lower.replace(/\s+/g, '-');
}

export function getAuthor(id: string): Author {
    const norm = normalizeAuthorId(id);
    if (authors[norm]) return authors[norm];

    const raw = String(id || '').trim();
    return {
        id: norm,
        name: raw || 'Contributor',
        role: "Contributor",
        specialties: [],
        nationality: "Unknown"
    };
}

/**
 * メンバーカード用シーケンス番号（AruihaYoruは0000、他は連番）
 */
export function getMemberSequenceId(usernameOrName?: string, explicitMemberId?: string | number): string {
    const raw = String(usernameOrName || '').trim();
    if (/aruiha/i.test(raw)) {
        return '0000';
    }

    if (explicitMemberId !== undefined && explicitMemberId !== null && String(explicitMemberId).trim() !== '') {
        const strId = String(explicitMemberId).trim();
        if (/^\d+$/.test(strId)) {
            return strId.padStart(4, '0');
        }
    }

    const norm = normalizeAuthorId(raw);
    if (norm === 'aruihayoru') {
        return '0000';
    }
    if (norm === 'ofuneko') {
        return '0001';
    }
    if (norm === 'okawa') {
        return '0002';
    }

    // 他の登録済み著者
    const authorKeys = Object.keys(authors).filter(k => k !== 'aruihayoru');
    const idx = authorKeys.indexOf(norm);
    if (idx !== -1) {
        return String(idx + 1).padStart(4, '0');
    }

    // 未知のアカウントに対する決定論的ハッシュ連番
    let hash = 0;
    for (let i = 0; i < raw.length; i++) {
        hash = (hash * 31 + raw.charCodeAt(i)) & 0xffffffff;
    }
    const fallbackNum = (Math.abs(hash) % 9998) + 2;
    return String(fallbackNum).padStart(4, '0');
}

export const getMemberId = getMemberSequenceId;

/**
 * 編集権限判定：記事の著者と現在ログイン中のアカウントが一致するか、または Admin/Root 権限を持つか判定
 */
export function canEditSpec(
    specAuthor: string | undefined | null,
    currentUsernameOrName: string | undefined | null,
    currentUserRole?: string | null
): boolean {
    if (currentUserRole && canManageUsers(currentUserRole)) return true;
    if (!specAuthor || !currentUsernameOrName) return false;
    const authorNorm = normalizeAuthorId(specAuthor);
    const userNorm = normalizeAuthorId(currentUsernameOrName);
    return authorNorm === userNorm;
}

/**
 * ロール階層定義 (Root > Admin > Editor > Researcher > Trust > Follower)
 */
export const ROLE_LEVELS: Record<string, number> = {
    root: 100,
    admin: 80,
    editor: 60,
    researcher: 40,
    trust: 20,
    follower: 10,
};

export function getRoleLevel(role?: string): number {
    if (!role) return 0;
    return ROLE_LEVELS[role.toLowerCase()] || 0;
}

export function canPatchFiles(role?: string): boolean {
    // Root, Admin, Editor がファイルパッチング可能
    return getRoleLevel(role) >= ROLE_LEVELS.editor;
}

export function canManageUsers(role?: string): boolean {
    // Root, Admin がユーザー管理可能
    return getRoleLevel(role) >= ROLE_LEVELS.admin;
}

export function getRoleDisplayBadge(role?: string, roleTitle?: string): string {
    if (roleTitle && roleTitle.trim()) return roleTitle.toUpperCase();
    const r = (role || 'MEMBER').toLowerCase();
    switch (r) {
        case 'root': return 'SINT // ROOT';
        case 'admin': return 'SINT // ARCHIVIST';
        case 'editor': return 'SINT // EDITOR';
        case 'researcher': return 'SINT // RESEARCHER';
        case 'trust': return 'SINT // TRUSTED';
        case 'follower': return 'SINT // OBSERVER';
        default: return r.toUpperCase();
    }
}

