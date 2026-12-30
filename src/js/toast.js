// 가벼운 안내 UI — 작업이 끝났을 때(저장·즐겨찾기) 짧게 뜨는 토스트와, 데이터를 못 받았을 때 "다시 시도"를 누를 수 있는 알림.
// 전체화면 페이지(검색·상세·코스)보다 위에 떠야 해서 #ui-root가 아니라 body에 직접 붙임.
import { el } from "./dom.js";

const BASE_STYLE =
    "position:fixed;left:50%;transform:translateX(-50%);bottom:calc(96px + env(safe-area-inset-bottom));z-index:20000;max-width:calc(100% - 48px);box-sizing:border-box;padding:12px 18px;border-radius:22px;background:rgba(30,32,36,.92);color:#fff;font:600 13px/1.4 system-ui;text-align:center;box-shadow:0 4px 14px rgba(0,0,0,.25)";

let toastEl = null;
let toastTimer = 0;

export function showToast(text, ms = 2200) {
    if (!toastEl) {
        toastEl = el(`<div role="status" aria-live="polite" style="${BASE_STYLE};pointer-events:none;opacity:0;transition:opacity .2s"></div>`);
        document.body.appendChild(toastEl);
    }
    toastEl.textContent = text;
    toastEl.style.opacity = "1";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toastEl.style.opacity = "0"), ms);
}

let noticeEl = null;

// 눌러서 다시 시도할 수 있는 실패 알림 — 토스트와 달리 사라지지 않고 떠 있다가 hideRetryNotice()로 내림.
export function showRetryNotice(text, onRetry) {
    if (!noticeEl) {
        noticeEl = el(`<div role="alert" style="${BASE_STYLE};display:none;cursor:pointer;bottom:calc(150px + env(safe-area-inset-bottom))"></div>`);
        document.body.appendChild(noticeEl);
    }
    noticeEl.onclick = () => {
        noticeEl.textContent = "불러오는 중…";
        noticeEl.onclick = null;
        onRetry();
    };
    noticeEl.innerHTML = "";
    noticeEl.append(`${text} · `);
    const retry = document.createElement("u");
    retry.textContent = "다시 시도";
    noticeEl.append(retry);
    noticeEl.style.display = "block";
}

export function hideRetryNotice() {
    if (noticeEl) noticeEl.style.display = "none";
}
