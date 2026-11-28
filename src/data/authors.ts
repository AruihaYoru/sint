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
        const res = await fetch(`${apiBase}/authors`, { signal: controller.signal });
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

// モジュール読み込み時に非同期初期化をキック（トップレベルawait非対応環境でも非同期解決）
loadAuthorsFromApi().catch(() => {});

export function getAuthor(id: string): Author {
    const key = (id || '').toLowerCase();
    return authors[key] || {
        id,
        name: id,
        role: "Contributor",
        specialties: [],
        nationality: "Unknown"
    };
}