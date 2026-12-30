// 명소 목록 행(사진·제목·태그·지역/거리·주소·하트) 렌더 — 검색 결과 페이지(search.js)와 지도의 "이 화면 명소" 목록(viewportList.js)이 같이 씀.
// 전부 HTML 문자열을 돌려주는 순수 함수(외부 데이터라 텍스트는 이스케이프함).
import { CATS, CONTENT_TYPE_TO_CAT, THUMB_PLACEHOLDER } from "./categories.js";

export function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function todayKst() {
    return new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" }); // YYYY-MM-DD
}

// 축제만: 진행 중이면 "진행 중", 시작 전이면 "D-n" + 기간("10.15~10.18"). 그 외 타입이거나 이미 끝났으면 null.
function festivalStatus(p) {
    if (p.contentTypeId !== CATS.festival.contentTypeId || !p.eventStartDate || !p.eventEndDate) return null;
    const today = todayKst();
    const md = (d) => d.slice(5).replace("-", ".");
    const period = p.eventStartDate === p.eventEndDate ? md(p.eventStartDate) : `${md(p.eventStartDate)}~${md(p.eventEndDate)}`;
    if (p.eventStartDate <= today && today <= p.eventEndDate) return { label: "진행 중", live: true, period };
    if (p.eventStartDate > today) {
        const days = Math.round((Date.parse(p.eventStartDate) - Date.parse(today)) / 86400000);
        return { label: `D-${days}`, live: false, period };
    }
    return null;
}

export function festivalChipHtml(p) {
    const status = festivalStatus(p);
    if (!status) return "";
    const chipStyle = status.live ? "background:#e8735c;color:#fff" : "background:#fff1ec;color:#c8502f";
    return `<div style="display:flex;align-items:center;gap:6px;margin-top:3px">
        <span style="font:700 10px system-ui;padding:1px 6px;border-radius:6px;${chipStyle}">${status.label}</span>
        <span style="font:600 11px system-ui;color:#c8502f">${status.period}</span>
    </div>`;
}

// 주소에서 "강원특별자치도 강릉시 " 같은 앞부분은 지역 표시와 겹쳐서 뗌.
export function shortAddress(p) {
    const prefix = `${[p.regionName, p.districtName].filter(Boolean).join(" ")} `;
    return p.addr1?.startsWith(prefix) ? p.addr1.slice(prefix.length) : p.addr1 || "";
}

// style="…" 속성 안(큰따옴표로 감싸짐)에 url('…')로 넣을 수 있게 따옴표·괄호를 무력화함.
function cssUrl(url) {
    return String(url).replace(/['"\\]/g, "").replace(/\(/g, "%28").replace(/\)/g, "%29");
}

export function thumbHtml(p, size, radius) {
    const style = p.firstImage
        ? `background-image:url('${cssUrl(p.firstImage)}');background-size:cover;background-position:center`
        : `background:${THUMB_PLACEHOLDER}`;
    return `<div style="width:${size}px;height:${size}px;border-radius:${radius}px;flex:none;${style}"></div>`;
}

export function tagHtml(p) {
    const cat = CATS[CONTENT_TYPE_TO_CAT[p.contentTypeId]];
    if (!cat) return "";
    return `<span style="font:600 9.5px system-ui;padding:1px 6px;border-radius:6px;white-space:nowrap;color:${cat.color};background:${cat.color}1f;flex:none">${cat.label}</span>`;
}

const HEART_ON = { glyph: "♥", color: "#e8735c" };
const HEART_OFF = { glyph: "♡", color: "rgba(0,0,0,.3)" };

export function heartHtml(fav, heartClass) {
    const h = fav ? HEART_ON : HEART_OFF;
    return `<div class="${heartClass}" style="width:30px;height:30px;display:flex;align-items:center;justify-content:center;flex:none;font:600 20px system-ui;cursor:pointer;color:${h.color}">${h.glyph}</div>`;
}

// 이미 그려진 하트 하나를 즐겨찾기 여부에 맞게 바꿈.
export function applyHeart(heartEl, fav) {
    if (!heartEl) return;
    const h = fav ? HEART_ON : HEART_OFF;
    heartEl.textContent = h.glyph;
    heartEl.style.color = h.color;
}

// 축제 상태를 한 줄 안에 끼우는 작은 칩(컴팩트 행용) — 진행 중이면 "진행 중", 시작 전이면 "D-n". 그 외엔 "".
function festivalInlineHtml(p) {
    const status = festivalStatus(p);
    if (!status) return "";
    const chipStyle = status.live ? "background:#e8735c;color:#fff" : "background:#fff1ec;color:#c8502f";
    return `<span style="font:700 10px system-ui;padding:1px 6px;border-radius:6px;white-space:nowrap;flex:none;${chipStyle}">${status.label}</span>`;
}

// 목록 한 줄. 쓰는 쪽이 정하는 값:
//   attrs: 행을 다시 찾을 때 쓰는 속성(예: `data-index="3"`) / itemClass·heartClass: 클릭 위임용 클래스
//   titleHtml: 이미 이스케이프(또는 강조 처리)된 제목 HTML / areaText: 이미 이스케이프된 "강릉시 · 4.8km"
//   favorite: 하트 상태 / selected: 지도에서 핀이 선택된 행(배경으로 표시)
//   compact: 좁은 시트용 낮은 행(사진 56px, 제목·태그/지역 두 줄 76px) — 기본(검색 결과 페이지)은 사진 76px 큰 행
export function placeRowHtml(p, { attrs, itemClass, heartClass, titleHtml, areaText, favorite, selected = false, compact = false }) {
    const background = selected ? ";background:#f4f6f2" : "";
    if (compact) {
        return `<div class="${itemClass}" ${attrs} style="display:flex;align-items:center;gap:12px;height:76px;box-sizing:border-box;padding:10px 14px;border-bottom:1px solid rgba(0,0,0,.06);cursor:pointer${background}">
            ${thumbHtml(p, 56, 12)}
            <div style="flex:1;min-width:0">
                <div style="font:700 14.5px system-ui;color:#1a1a1a;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${titleHtml}</div>
                <div style="display:flex;align-items:center;gap:6px;margin-top:4px;min-width:0">${tagHtml(p)}${festivalInlineHtml(p)}<span style="font:500 11px system-ui;color:rgba(0,0,0,.45);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0">${areaText}</span></div>
            </div>
            ${heartHtml(favorite, heartClass)}
        </div>`;
    }
    return `<div class="${itemClass}" ${attrs} style="display:flex;align-items:flex-start;gap:12px;padding:12px 14px;border-bottom:1px solid rgba(0,0,0,.06);cursor:pointer${background}">
            ${thumbHtml(p, 76, 14)}
            <div style="flex:1;min-width:0">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px">
                    <div style="font:700 14.5px system-ui;color:#1a1a1a;line-height:1.3">${titleHtml}</div>
                    ${heartHtml(favorite, heartClass)}
                </div>
                <div style="display:flex;align-items:center;gap:6px;margin-top:1px">${tagHtml(p)}<span style="font:500 11px system-ui;color:rgba(0,0,0,.45)">${areaText}</span></div>
                ${festivalChipHtml(p)}
                <div style="font:500 11px system-ui;color:rgba(0,0,0,.45);margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(shortAddress(p))}</div>
            </div>
        </div>`;
}
