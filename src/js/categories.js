// 카테고리(관광지/문화시설/축제) 정의 — zoomUI.js/search.js/coursePlanner.js가 공유해서 씀
import { el } from "./dom.js";

// color = 진한 색(선택된 핀·활성 칩), soft = 연한 색(선택 안 된 핀·클러스터) — 같은 색조에서 채도·명도만 맞춰서 네이버 지도 위에서 덜 튀게 함.
// 아이콘(icon)은 12x12 뷰박스 기준 path/shape 마크업 — 색은 쓰는 쪽에서 fill로 지정.
export const CATS = {
    tourist: { label: "관광지", color: "#0b7a61", soft: "#85d6c0", contentTypeId: 12, icon: '<path d="M1 10.5 L5 3.5 L7.3 7.4 L8.7 5.4 L11 10.5 Z"/>' },
    culture: {
        label: "문화시설",
        color: "#6f45d9",
        soft: "#b29ee5",
        contentTypeId: 14,
        icon: '<path d="M1 4.6 L6 1.4 L11 4.6 Z"/><rect x="2.2" y="5.6" width="1.5" height="3.9"/><rect x="5.25" y="5.6" width="1.5" height="3.9"/><rect x="8.3" y="5.6" width="1.5" height="3.9"/><rect x="1" y="10" width="10" height="1.2"/>',
    },
    festival: { label: "축제", color: "#c2410c", soft: "#eea18b", contentTypeId: 15, icon: '<path d="M6 0.6 L7.4 4.6 L11.4 6 L7.4 7.4 L6 11.4 L4.6 7.4 L0.6 6 L4.6 4.6 Z"/>' },
};

export const CONTENT_TYPE_TO_CAT = Object.fromEntries(
    Object.entries(CATS).map(([key, v]) => [v.contentTypeId, key])
);

// "전체" 칩/클러스터에 쓰는 색·아이콘(카테고리 4종 중 하나가 아니라 별도로 정함).
const ALL_STYLE = { color: "#1e3a5f", soft: "#92b4dd", icon: '<circle cx="3.4" cy="3.4" r="1.7"/><circle cx="8.6" cy="3.4" r="1.7"/><circle cx="3.4" cy="8.6" r="1.7"/><circle cx="8.6" cy="8.6" r="1.7"/>' };

// activeCat("all" 포함)에 대한 {color, icon}을 돌려줌 — zoomUI.js가 클러스터·핀·라벨 색/아이콘을 고를 때 씀.
export function catStyle(key) {
    return key === "all" ? ALL_STYLE : CATS[key];
}

export const THUMB_PLACEHOLDER = "repeating-linear-gradient(45deg,#e2e6de 0 6px,#d7dbd2 6px 12px)";

const CHIP_DEFS = [{ key: "all", label: "전체", ...ALL_STYLE }, ...Object.entries(CATS).map(([key, v]) => ({ key, label: v.label, color: v.color, soft: v.soft }))];

// hex 색을 흰색 쪽으로 섞어서 옅은 톤을 만듦(클러스터 뒤/중간 레이어, 활성 칩 배경용).
export function lighten(hex, amount) {
    const n = parseInt(hex.slice(1), 16);
    const mix = (c) => Math.round(c + (255 - c) * amount);
    return `rgb(${mix((n >> 16) & 255)},${mix((n >> 8) & 255)},${mix(n & 255)})`;
}

// 카테고리 칩 렌더링 — 지도 상단 필터(zoomUI.js), 검색결과 페이지 필터(search.js) 둘 다 재사용
// counts: { all, tourist, culture, festival } 형태로 주면 칩 라벨에 건수를 붙임(검색결과 페이지용)
// showAll: "전체" 칩을 넣을지(지도 쪽은 칩을 다시 눌러 해제하는 방식이라 뺌) / large: 지도 위에 얹는 큰 칩 크기
// 활성 칩은 지도의 클러스터와 같은 톤(연한 배경 + 연한 테두리 + 진한 색 글자)이라 필터링되는 마커와 색이 맞음.
export function renderChipsInto(container, activeKey, onSelect, counts = null, { showAll = true, large = false } = {}) {
    container.innerHTML = "";
    const base = large
        ? "display:flex;align-items:center;flex:none;box-sizing:border-box;height:36px;padding:0 14px;border-radius:18px;font:600 14px system-ui;border:1.5px solid"
        : "border-radius:12px;padding:5px 10px;font:600 10.5px system-ui;border:1px solid";
    CHIP_DEFS.filter((c) => showAll || c.key !== "all").forEach((c) => {
        const active = c.key === activeKey;
        const look = active
            ? `background:${lighten(c.soft, 0.78)};color:${c.color};border-color:${c.soft}`
            : `background:#fff;color:rgba(0,0,0,${large ? ".75" : ".6"});border-color:${large ? "#fff" : "rgba(0,0,0,.12)"}`;
        const shadow = large ? ";box-shadow:0 1px 6px rgba(0,0,0,.2)" : "";
        const chip = el(`<div style="${base};white-space:nowrap;cursor:pointer;${look}${shadow}">${c.label}${counts ? ` ${counts[c.key] ?? 0}` : ""}</div>`);
        chip.addEventListener("click", () => onSelect(c.key));
        container.appendChild(chip);
    });
}
