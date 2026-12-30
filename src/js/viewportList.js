// 지도 "이 화면 명소" 목록 — 하단 알약 버튼 + 3단(미리보기·중간·크게) 시트. (설계: docs/session-handoff.md "🆕 지도 화면 안 명소 목록")
//
// 화면 안 명소가 뭔지는 zoomUI.js가 로컬 좌표 캐시로 골라서 update(items)로 넘겨줌 — 여기는 보여주는 일만 함.
//  · 알약: 1~LIST_MAX_ITEMS곳이면 "이 화면 명소 N곳"(누르면 시트), 더 많으면 확대 안내(비활성), 0곳이면 숨김.
//  · 시트: 알약을 누른 순간의 목록을 스냅샷으로 고정함(지도를 움직여도 목록은 안 바뀜). 정렬은 기기에서 — 내 위치를 이미
//    알면 거리순, 모르면 지도 중심 기준(위치 권한은 여기서 요청하지 않음). 행에 보여줄 제목·사진은 좌표 캐시에 없어서
//    PAGE_SIZE개씩 POST /api/tourism/items/batch로 받아옴 — 서버로 가는 건 명소 id뿐이고, 쿼리가 아니라 본문으로 보냄
//    (백엔드 요청 로그가 쿼리스트링을 저장해서).
//  · 시트는 위쪽 손잡이·제목 줄을 끌어서 3단으로 바꿈(미리보기 / 중간 / 크게). 행을 탭하면 미리보기로 내려가서 지도의 선택된 핀이 보이게 함.
//  · 시트가 열린 뒤 지도가 움직이면 "이 지역으로 새로고침" 칩이 뜸(목록이 저절로 바뀌지는 않음).
import { el } from "./dom.js";
import { getFavorites, toggleFavorite } from "./favoritesStore.js";
import { formatDistance, haversineKm } from "./geo.js";
import { applyHeart, escapeHtml, placeRowHtml } from "./placeRow.js";
import { apiFetch } from "./userApi.js";

export const LIST_MAX_ITEMS = 200; // 이보다 많으면 목록 대신 "확대하면 열려요" 안내
const PAGE_SIZE = 50; // 서버 배치 조회 상한(50)과 같음 — 스크롤이 끝에 닿을 때마다 이만큼씩 받아 그림
const SHEET_RATIO = 0.46; // "중간" 단계 높이 = 화면 높이의 이만큼(지도가 위쪽 절반 조금 넘게 남음)
const PEEK_PX = 184; // "미리보기" 단계 높이 — 제목 줄 + 행 1.7개쯤(다음 행이 살짝 보여서 스크롤할 수 있다는 걸 알려줌)
const FULL_GAP_PX = 4; // "크게" 단계에서 상단 바(검색창·칩) 아래로 남기는 간격
const SHEET_TRANSITION = "transform .25s ease";
const SNAP_VELOCITY = 0.5; // px/ms — 이보다 빠르게 끌고 놓으면 거리와 상관없이 그 방향 다음 단계로
const STAGES = ["peek", "half", "full"];

const PILL_BASE = "position:fixed;left:50%;bottom:28px;transform:translateX(-50%);align-items:center;box-sizing:border-box;max-width:calc(100% - 144px);border:none;font:700 14px system-ui;cursor:pointer;white-space:nowrap";
const PILL_READY = `${PILL_BASE};display:flex;gap:8px;height:44px;padding:0 16px 0 14px;border-radius:22px;background:#1a1a1a;color:#fff;box-shadow:0 3px 10px rgba(0,0,0,.28)`;
const PILL_FULL = `${PILL_BASE};display:flex;gap:10px;padding:8px 18px 8px 14px;border-radius:26px;background:#fff;color:#1a1a1a;box-shadow:0 3px 10px rgba(0,0,0,.2);cursor:default`;

// 거리 오름차순(같으면 contentId 순 — 새로고침해도 순서가 흔들리지 않게).
export function sortByDistance(items, origin) {
    return items
        .map((p) => [p, haversineKm(origin.lat, origin.lng, p.mapY, p.mapX)])
        .sort((a, b) => a[1] - b[1] || a[0].contentId - b[0].contentId)
        .map(([p]) => p);
}

// map: 네이버 지도 / getMyLocation: 마지막으로 알아낸 내 위치({lat,lng}|null)
// onRowTap(p): 행을 탭했을 때(지도에서 핀 선택 → 한 번 더 탭하면 상세는 zoomUI.js가 처리)
// onFavoriteToggled: 행의 하트로 즐겨찾기가 바뀌었을 때(지도의 즐겨찾기 마커를 다시 그리는 용도)
// onSheetChange(px): 시트가 열리면 높이(px), 닫히면 0 — 시트에 가려지는 지도 위 버튼들을 올리고 내리는 용도
export function initViewportList(map, { getMyLocation = () => null, onRowTap, onFavoriteToggled, onSheetChange } = {}) {
    const uiRoot = document.getElementById("ui-root");

    const pill = el(`<button type="button" class="ui-vlist-pill" style="${PILL_READY};display:none"></button>`);
    const sheet = el(`
        <div class="ui-vlist-sheet" style="position:fixed;left:0;right:0;bottom:0;display:none;flex-direction:column;background:#fff;border-radius:20px 20px 0 0;box-shadow:0 -4px 16px rgba(0,0,0,.15);transform:translateY(100%);transition:${SHEET_TRANSITION}">
            <div class="ui-vlist-refresh" style="display:none;position:absolute;left:50%;top:-44px;transform:translateX(-50%);align-items:center;gap:6px;height:32px;box-sizing:border-box;padding:0 14px;border-radius:16px;background:#1a1a1a;color:#fff;font:700 12px system-ui;white-space:nowrap;box-shadow:0 3px 10px rgba(0,0,0,.25);cursor:pointer"></div>
            <div class="ui-vlist-grab" style="touch-action:none;cursor:grab;border-bottom:1px solid rgba(0,0,0,.06)">
                <div style="display:flex;justify-content:center;padding:8px 0 6px"><span style="display:block;width:36px;height:4px;border-radius:2px;background:#d3d6db"></span></div>
                <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:4px 16px 10px">
                    <div class="ui-vlist-title" style="font:700 15px system-ui;color:#1a1a1a"></div>
                    <div class="ui-vlist-sort" style="font:600 12px system-ui;color:rgba(0,0,0,.5)"></div>
                </div>
            </div>
            <div style="position:relative;flex:1;min-height:0">
                <div class="ui-vlist-list" style="position:absolute;left:0;top:0;right:0;bottom:0;overflow-y:auto;padding-bottom:env(safe-area-inset-bottom)">
                    <div class="ui-vlist-rows"></div>
                    <div class="ui-vlist-footer" style="padding:18px 14px;text-align:center;font:500 12px system-ui;color:rgba(0,0,0,.4)"></div>
                </div>
            </div>
        </div>
    `);
    uiRoot.append(pill, sheet);

    const grab = sheet.querySelector(".ui-vlist-grab");
    const titleEl = sheet.querySelector(".ui-vlist-title");
    const sortEl = sheet.querySelector(".ui-vlist-sort");
    const list = sheet.querySelector(".ui-vlist-list");
    const rows = sheet.querySelector(".ui-vlist-rows");
    const footer = sheet.querySelector(".ui-vlist-footer");
    const refreshChip = sheet.querySelector(".ui-vlist-refresh");

    let current = null; // 지금 화면 안 명소(zoomUI가 idle마다 갱신) — null이면 이 기능을 쉬는 상태(뱃지 단계·즐겨찾기 모드 등)
    // 시트가 열려 있는 동안만 있음: { ids(정렬된 contentId), idSet, me, rendered, loading, done, failed }
    // 닫거나 새로고침하면 새 객체로 바뀌어서, 늦게 도착한 이전 응답은 `snapshot !== snap`으로 걸러냄(레이스 방지).
    let snapshot = null;
    // 시트는 "크게" 높이(fullPx)로 만들어 두고 translateY로 내려서 단계를 만듦 — 보이는 높이가 stagePx.
    let stage = "half";
    let stagePx = 0; // 지금 보이는 높이(닫혀 있으면 0)
    let fullPx = 0;
    let selectedId = null; // 지도에서 선택된 핀의 contentId — 같은 행을 배경색으로 표시
    let favoriteIds = new Set();
    let pillSignature = "";
    const itemCache = new Map(); // contentId → 표시용 명소 정보(시트를 다시 열어도 재요청 안 함)

    // ---------- 알약 ----------
    function renderPill() {
        const count = current?.length ?? 0;
        const state = !current || count === 0 || snapshot ? "hidden" : count > LIST_MAX_ITEMS ? "full" : "ready";
        const signature = `${state}:${count}`;
        if (signature === pillSignature) return; // idle마다 불리니 바뀐 게 없으면 DOM을 안 건드림
        pillSignature = signature;

        if (state === "hidden") {
            pill.style.display = "none";
            return;
        }
        const label = `이 화면 명소 ${count.toLocaleString()}곳`;
        if (state === "ready") {
            pill.style.cssText = PILL_READY;
            pill.disabled = false;
            pill.innerHTML = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" style="flex:none"><path d="M3 4.5h12M3 9h12M3 13.5h12"/></svg><span>${label}</span><svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="flex:none"><path d="M3 9l4-4 4 4"/></svg>`;
        } else {
            pill.style.cssText = PILL_FULL;
            pill.disabled = true;
            pill.innerHTML = `<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="rgba(0,0,0,.5)" stroke-width="1.8" stroke-linecap="round" style="flex:none"><circle cx="8.5" cy="8.5" r="5.5"/><path d="M12.6 12.6L17 17M8.5 6v5M6 8.5h5"/></svg><span style="display:flex;flex-direction:column;gap:1px;min-width:0;text-align:left"><span style="font:700 14px system-ui;color:#1a1a1a">${label}</span><span style="font:500 11.5px system-ui;line-height:1.35;color:rgba(0,0,0,.5);white-space:normal">${LIST_MAX_ITEMS}곳 이하로 확대하면 목록이 열려요</span></span>`;
        }
    }

    // ---------- 행 ----------
    function areaAndDistance(p) {
        const me = snapshot?.me;
        const distance = me ? formatDistance(haversineKm(me.lat, me.lng, p.mapY, p.mapX)) : "";
        return [p.districtName || p.regionName, distance].filter(Boolean).map(escapeHtml).join(" · ");
    }

    function rowHtml(p) {
        return placeRowHtml(p, {
            attrs: `data-id="${p.contentId}"`,
            itemClass: "ui-vlist-item",
            heartClass: "ui-vlist-heart",
            titleHtml: escapeHtml(p.title),
            areaText: areaAndDistance(p),
            favorite: favoriteIds.has(p.contentId),
            selected: p.contentId === selectedId,
            compact: true,
        });
    }

    function renderFooter() {
        const snap = snapshot;
        let text = "";
        if (snap?.failed) text = `목록을 불러오지 못했어요${typeof snap.failed === "string" ? ` (${snap.failed})` : ""} · 탭해서 다시 시도`; // 예: (HTTP 404) — 서버가 이 API를 아직 모르는 경우
        else if (snap?.loading) text = "불러오는 중…";
        else if (snap?.done && rows.childElementCount === 0) text = "표시할 명소가 없어요";
        footer.textContent = text;
        footer.style.cursor = snap?.failed ? "pointer" : "";
    }

    // 표시용 정보(제목·사진·주소)가 아직 없는 id만 서버에서 받아옴 — 서버에 없는 id(그새 삭제된 명소)는 그냥 안 옴.
    async function ensureItems(ids) {
        const missing = ids.filter((id) => !itemCache.has(id));
        if (missing.length === 0) return;
        const res = await apiFetch("/api/tourism/items/batch", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids: missing }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        for (const p of await res.json()) itemCache.set(p.contentId, p);
    }

    // 정렬된 id의 다음 PAGE_SIZE개를 받아 뒤에 덧붙임 — 스크롤이 끝에 닿으면 maybeLoadMore가 부름
    async function loadMore() {
        const snap = snapshot;
        if (!snap || snap.loading || snap.done) return;
        snap.loading = true;
        snap.failed = false;
        renderFooter();
        const pageIds = snap.ids.slice(snap.rendered, snap.rendered + PAGE_SIZE);
        try {
            await ensureItems(pageIds);
        } catch (err) {
            console.error("명소 목록을 불러오지 못했어요:", err);
            snap.loading = false;
            snap.failed = err.message || true; // 같은 실패를 스크롤마다 되풀이하지 않게 멈추고, 푸터를 탭하면 다시 시도(사유는 푸터에 같이 보임)
            if (snapshot === snap) renderFooter();
            return;
        }
        snap.loading = false;
        if (snapshot !== snap) return; // 그새 닫았거나 새로고침했으면 이 결과는 무시
        rows.insertAdjacentHTML("beforeend", pageIds.map((id) => itemCache.get(id)).filter(Boolean).map(rowHtml).join(""));
        snap.rendered += pageIds.length;
        snap.done = snap.rendered >= snap.ids.length;
        renderFooter();
        setTimeout(maybeLoadMore, 0); // 한 화면이 안 채워졌으면 바로 이어서 불러옴
    }

    function maybeLoadMore() {
        const snap = snapshot;
        if (!snap || snap.loading || snap.done || snap.failed) return;
        if (list.scrollTop + list.clientHeight >= list.scrollHeight - 400) loadMore();
    }

    // ---------- 시트 ----------
    function startSnapshot(items) {
        const me = getMyLocation();
        const center = map.getCenter();
        const ids = sortByDistance(items, me ?? { lat: center.y, lng: center.x }).map((p) => p.contentId);
        snapshot = { ids, idSet: new Set(ids), me, rendered: 0, loading: false, done: false, failed: false };
        rows.innerHTML = "";
        list.scrollTop = 0;
        titleEl.textContent = `이 화면 명소 ${ids.length.toLocaleString()}곳`;
        sortEl.textContent = me ? "가까운순" : "화면 중심 가까운순";
        refreshChip.style.display = "none";
        renderFooter();
        loadMore();
    }

    function stageHeights() {
        const top = document.querySelector(".ui-top")?.getBoundingClientRect().bottom ?? 120;
        const full = Math.round(window.innerHeight - top - FULL_GAP_PX);
        const half = Math.round(window.innerHeight * SHEET_RATIO);
        return { peek: Math.min(PEEK_PX, half), half: Math.min(half, full), full };
    }

    // 단계를 바꿈 — 시트를 translateY로 내리고, 가려진 만큼 목록 아래에 여백을 줘서 끝 행도 스크롤해서 볼 수 있게 함.
    function setStage(next, animate = true) {
        const heights = stageHeights();
        fullPx = heights.full;
        stage = next;
        stagePx = heights[next];
        sheet.style.height = `${fullPx}px`;
        sheet.style.transition = animate ? SHEET_TRANSITION : "none";
        sheet.style.transform = `translateY(${fullPx - stagePx}px)`;
        list.style.paddingBottom = `calc(${fullPx - stagePx}px + env(safe-area-inset-bottom))`;
        onSheetChange?.(stagePx, stage);
    }

    function open() {
        if (snapshot || !current || current.length === 0 || current.length > LIST_MAX_ITEMS) return;
        sheet.style.display = "flex";
        const heights = stageHeights();
        sheet.style.transition = "none";
        sheet.style.height = `${heights.full}px`;
        sheet.style.transform = "translateY(100%)"; // 아래로 숨은 상태를 먼저 그려야 올라오는 슬라이드가 걸림
        void sheet.offsetHeight;
        startSnapshot(current);
        setStage("half");
        renderPill();
        syncHearts();
    }

    function close() {
        if (!snapshot) return;
        snapshot = null;
        stagePx = 0;
        sheet.style.transition = SHEET_TRANSITION;
        sheet.style.transform = "translateY(100%)";
        setTimeout(() => {
            if (!snapshot) sheet.style.display = "none"; // 닫는 중에 다시 열렸으면 그대로 둠
        }, 260);
        renderPill();
        onSheetChange?.(0, null);
    }

    // 지도가 움직여서 화면 안 명소가 시트 목록과 달라졌으면 새로고침 칩을 띄움(새로 고칠 수 있는 상태일 때만).
    function updateRefreshChip() {
        const refreshable = current && current.length > 0 && current.length <= LIST_MAX_ITEMS;
        const changed = refreshable && (current.length !== snapshot.idSet.size || current.some((p) => !snapshot.idSet.has(p.contentId)));
        refreshChip.style.display = changed ? "flex" : "none";
        if (changed) {
            refreshChip.innerHTML = `<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M11.5 7a4.5 4.5 0 1 1-1.4-3.2M11.5 2.2v2.6H8.9"/></svg>이 지역으로 새로고침 · ${current.length.toLocaleString()}곳`;
        }
    }

    // ---------- 즐겨찾기 하트 ----------
    async function syncHearts() {
        const favorites = await getFavorites();
        favoriteIds = new Set(favorites.map((f) => f.contentId));
        rows.querySelectorAll(".ui-vlist-item").forEach((row) => {
            applyHeart(row.querySelector(".ui-vlist-heart"), favoriteIds.has(Number(row.dataset.id)));
        });
    }

    // ---------- 이벤트 ----------
    pill.addEventListener("click", open);

    // 손잡이·제목 줄을 끌어 단계 바꾸기: 손가락을 따라가다가, 놓을 때 빠르게 끌었으면 그 방향 다음 단계로 / 천천히면 가장 가까운 단계로.
    // 미리보기보다 더 내려서 놓으면 닫힘. 끌지 않고 탭만 하면 미리보기↔중간(크게면 중간으로).
    let drag = null;
    grab.addEventListener("pointerdown", (e) => {
        if (!snapshot) return;
        grab.setPointerCapture(e.pointerId);
        drag = { startY: e.clientY, startShown: stagePx, shown: stagePx, startStage: stage, lastY: e.clientY, lastT: e.timeStamp, velocity: 0, moved: false };
        sheet.style.transition = "none";
    });
    grab.addEventListener("pointermove", (e) => {
        if (!drag) return;
        const dy = e.clientY - drag.startY;
        if (Math.abs(dy) > 6) drag.moved = true;
        const dt = e.timeStamp - drag.lastT;
        if (dt > 0) drag.velocity = (e.clientY - drag.lastY) / dt; // 아래로 끌면 +
        drag.lastY = e.clientY;
        drag.lastT = e.timeStamp;
        drag.shown = Math.min(fullPx, Math.max(0, drag.startShown - dy));
        sheet.style.transform = `translateY(${fullPx - drag.shown}px)`;
    });
    function endDrag() {
        const d = drag;
        drag = null;
        if (!d || !snapshot) return;
        if (!d.moved) {
            setStage(d.startStage === "peek" ? "half" : d.startStage === "half" ? "peek" : "half");
            return;
        }
        const heights = stageHeights();
        const index = STAGES.indexOf(d.startStage);
        if (Math.abs(d.velocity) > SNAP_VELOCITY) {
            if (d.velocity > 0 && index === 0) return close();
            setStage(STAGES[Math.max(0, Math.min(STAGES.length - 1, index + (d.velocity < 0 ? 1 : -1)))]);
            return;
        }
        if (d.shown < heights.peek * 0.6) return close();
        setStage(STAGES.reduce((best, name) => (Math.abs(heights[name] - d.shown) < Math.abs(heights[best] - d.shown) ? name : best)));
    }
    grab.addEventListener("pointerup", endDrag);
    grab.addEventListener("pointercancel", endDrag);
    refreshChip.addEventListener("click", () => {
        if (!snapshot || !current || current.length === 0 || current.length > LIST_MAX_ITEMS) return;
        startSnapshot(current);
    });
    footer.addEventListener("click", () => {
        if (snapshot?.failed) loadMore();
    });
    list.addEventListener("scroll", maybeLoadMore, { passive: true });

    list.addEventListener("click", async (e) => {
        const row = e.target.closest(".ui-vlist-item");
        if (!row) return;
        const p = itemCache.get(Number(row.dataset.id));
        if (!p) return;
        const heart = e.target.closest(".ui-vlist-heart");
        if (!heart) {
            // 시트를 미리보기로 내려서 지도의 선택된 핀이 보이게 하고, 그 행이 맨 위에 오게 스크롤해 둠(한 번 더 탭하면 상세).
            setStage("peek");
            list.scrollTo({ top: row.offsetTop, behavior: "smooth" });
            onRowTap?.(p);
            return;
        }
        const nowFav = await toggleFavorite(p);
        if (nowFav) favoriteIds.add(p.contentId);
        else favoriteIds.delete(p.contentId);
        applyHeart(heart, nowFav);
        onFavoriteToggled?.();
    });

    // 시트 안에서의 탭은 지도 쪽 "빈 곳을 누르면 핀 선택 해제" 같은 문서 전체 클릭 처리로 번지지 않게 막음 —
    // 그래야 행을 탭해서 선택한 핀이 방금 그 탭 때문에 바로 해제되지 않음.
    sheet.addEventListener("click", (e) => e.stopPropagation());

    // 검색·결과 페이지와 같음 — 손잡이·제목 줄 같은 고정 영역이나, 내용이 짧아 스크롤할 게 없는 목록을 끌면 페이지째 밀려서 막음
    sheet.addEventListener(
        "touchmove",
        (e) => {
            const scrollable = list.contains(e.target) && list.scrollHeight > list.clientHeight;
            if (!scrollable) e.preventDefault();
        },
        { passive: false }
    );

    return {
        // items: 지금 화면 안 명소({contentId, contentTypeId, mapX, mapY, …}) 배열 / null: 이 기능을 쉬어야 하는 상태(알약 숨김 + 시트 닫음)
        update(items) {
            current = items;
            if (!items) close();
            renderPill();
            if (snapshot) updateRefreshChip();
        },
        close,
        // 지도에서 선택된 핀이 바뀌었을 때(없으면 null) — 같은 행을 배경색으로 표시
        setSelected(contentId) {
            selectedId = contentId;
            rows.querySelectorAll(".ui-vlist-item").forEach((row) => {
                row.style.background = Number(row.dataset.id) === contentId ? "#f4f6f2" : "";
            });
        },
        // 다른 화면(상세 페이지·검색 결과)에서 즐겨찾기가 바뀐 걸 열려 있는 시트의 하트에 반영
        refreshHearts() {
            if (snapshot) syncHearts();
        },
        isOpen: () => snapshot !== null,
        // 지금 시트에 가려진 화면 아래쪽 높이(px) — 선택한 핀이 시트 뒤로 숨지 않게 지도를 올릴지 판단하는 데 씀
        visiblePx: () => stagePx,
    };
}
