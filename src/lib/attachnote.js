/**
 * AruihaYoru専用の付箋 (attachnote.js)
 */
let isAttached = false;

export function attachStickyNote(cardElement) {
    if (isAttached || !cardElement) return;
    isAttached = true;

    // Zen Kurenaido フォントを動的ロード
    if (!document.getElementById('font-zen-kurenaido')) {
        const link = document.createElement('link');
        link.id = 'font-zen-kurenaido';
        link.rel = 'stylesheet';
        link.href = 'https://fonts.googleapis.com/css2?family=Zen+Kurenaido&display=swap';
        document.head.appendChild(link);
    }

    // 付箋スタイル（ホバー・クリック不要、右下寄りに配置）
    if (!document.getElementById('style-sticky-note')) {
        const style = document.createElement('style');
        style.id = 'style-sticky-note';
        style.textContent = `
            .sint-sticky-wrapper {
                position: absolute;
                bottom: 30px;
                right: 10px;
                transform: rotate(5deg);
                z-index: 50;
                pointer-events: none;
            }

            .sint-sticky-note {
                position: relative;
                width: 175px;
                box-sizing: border-box;
                padding: 12px 14px;
                background-color: #fdfbae;
                background-image: radial-gradient(circle at 10% 90%, rgba(0, 0, 0, 0.03) 0%, transparent 30%);
                border-left: 1px solid rgba(0, 0, 0, 0.05);
                border-bottom-right-radius: 40px 8px;
                box-shadow: 2px 8px 20px rgba(0, 0, 0, 0.18), 0 1px 3px rgba(0, 0, 0, 0.08);
                color: #1a1a1a;
                font-family: 'Zen Kurenaido', sans-serif;
                font-size: 0.88rem;
                font-weight: 400;
                line-height: 1.4;
                letter-spacing: 0.02em;
                user-select: none;
                -webkit-user-select: none;
            }

            .sint-sticky-note p {
                margin: 0;
                padding: 0;
                line-height: inherit;
                font-family: inherit;
                color: inherit;
                font-size: inherit;
            }

            .sint-sticky-note::before {
                content: '';
                position: absolute;
                top: -8px;
                left: 50%;
                transform: translateX(-50%);
                width: 40px;
                height: 16px;
                background: rgba(255, 255, 255, 0.45);
                box-shadow: 0 1px 2px rgba(0, 0, 0, 0.1);
                pointer-events: none;
            }
        `;
        document.head.appendChild(style);
    }

    const wrapper = document.createElement('div');
    wrapper.className = 'sint-sticky-wrapper';
    wrapper.innerHTML = `
        <div class="sint-sticky-note">
            <p>廊下に落ちていました。<br>次は気をつけて。</p>
        </div>
    `;

    cardElement.appendChild(wrapper);
}
