// 검색 — 지역명(클라이언트 필터링) + 명소(/api/tourism/search) 통합 검색.
// 입력 중엔 드롭다운으로, Enter 제출/"전체 보기" 시 전체화면 결과 페이지로 보여줌.
import { el } from "./dom.js";
import { attachBannerToPage } from "./bannerAd.js";
import { registerBackLayer } from "./backNav.js";
import { CATS, lighten, renderChipsInto } from "./categories.js";
import { getFavorites, toggleFavorite } from "./favoritesStore.js";
import { formatDistance, haversineKm } from "./geo.js";
import { escapeHtml, festivalChipHtml, placeRowHtml, shortAddress, tagHtml, thumbHtml } from "./placeRow.js";
import { apiFetch } from "./userApi.js";
import { track } from "./track.js";

const DROPDOWN_LIMIT = 6; // 검색 페이지에서 입력 중에는 후보를 몇 개만 보여주고, 나머지는 맨 밑 "전체 보기"로 결과 페이지에서 봄
const PAGE_SIZE = 50; // 결과 페이지에서 스크롤이 끝에 닿을 때마다 이어서 받는(보여주는) 개수
const REGION_SHORT = {
    서울특별시: "서울", 부산광역시: "부산", 대구광역시: "대구", 인천광역시: "인천", 대전광역시: "대전", 울산광역시: "울산", 세종특별자치시: "세종",
    경기도: "경기", 강원특별자치도: "강원", 충청북도: "충북", 충청남도: "충남", 전북특별자치도: "전북", 경상북도: "경북", 경상남도: "경남",
    제주특별자치도: "제주", 전남광주통합특별시: "전남·광주",
};
const DISTANCE_FETCH_CHUNK = 200; // 서버 limit 상한
// 가까운순은 내 위치를 서버로 보내지 않고(법률상 위치정보 비전송) 기기에서 정렬해야 해서, 전체를 받아야 정렬이 정확함 —
// 그래서 이 개수까지만 받아 정렬하고, 넘는 검색어는 "상위 N건 기준"으로 안내함.
const DISTANCE_MAX_ITEMS = 2000;

const SORTS = [
    { key: "relevance", label: "관련도순" },
    { key: "distance", label: "가까운순" },
    { key: "name", label: "이름순" },
];

// 검색어(공백으로 나뉜 각 단어)와 일치하는 부분을 강조 — 외부 데이터(제목)라 전부 이스케이프한 뒤 감쌈.
function highlight(text, query) {
    const source = String(text ?? "");
    const lower = source.toLowerCase();
    const ranges = [];
    for (const token of query.toLowerCase().split(/\s+/).filter(Boolean)) {
        let from = 0;
        for (let at = lower.indexOf(token, from); at !== -1; at = lower.indexOf(token, from)) {
            ranges.push([at, at + token.length]);
            from = at + token.length;
        }
    }
    ranges.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const r of ranges) {
        const last = merged[merged.length - 1];
        if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
        else merged.push([...r]);
    }
    let html = "";
    let cursor = 0;
    for (const [start, end] of merged) {
        html += escapeHtml(source.slice(cursor, start));
        html += `<span style="font-weight:800;color:#e8735c">${escapeHtml(source.slice(start, end))}</span>`;
        cursor = end;
    }
    return html + escapeHtml(source.slice(cursor));
}

// topEl: 검색창을 끼워넣을 상단 바(카테고리 칩은 zoomUI.js가 이미 그 안에 넣어둠) — 검색창이 칩보다 위에 오도록 prepend함
// getAreaStats(contentTypeId?): 시/도·시군구별 명소 수({regions, districts}) — 지역 후보 행과 "지역 바로가기"가 씀(카테고리를 주면 그 카테고리만 셈)
// getMyLocation: 마지막으로 알아낸 내 위치({lat,lng}|null) / requestLocation: 위치 권한을 요청해 내 위치를 알아냄(실패 시 null)
// onFavoriteToggled: 결과 목록의 하트로 즐겨찾기가 바뀌었을 때 호출(지도의 즐겨찾기 마커를 다시 그리는 용도)
// detailPage: initDetailPage()가 반환한 { showSheet, showDetailPage } — 검색 결과 클릭 시 그대로 재사용
export function initSearch(
    map,
    topEl,
    { getAreaStats, getMyLocation = () => null, requestLocation = async () => null, onFavoriteToggled, detailPage } = {}
) {
    const uiRoot = document.getElementById("ui-root");
    const mapEl = document.getElementById("map");

    function distanceText(p) {
        const me = getMyLocation();
        return me ? formatDistance(haversineKm(me.lat, me.lng, p.mapY, p.mapX)) : "";
    }

    // "강릉시 · 4.8km" — 거리는 내 위치를 알고 있을 때만 붙음
    function areaAndDistance(p) {
        return [p.districtName || p.regionName, distanceText(p)].filter(Boolean).map(escapeHtml).join(" · ");
    }

    // --- 지도 위 검색창(탭하면 검색 페이지가 열림) + 검색 페이지(전체 화면: 입력창 + 후보) ---
    const searchWrap = el(`
        <div class="ui-search-wrap">
            <div class="ui-search-trigger" style="height:48px;box-sizing:border-box;background:#fff;border-radius:24px;padding:0 20px;display:flex;align-items:center;font:500 15px system-ui;color:#757575;box-shadow:0 2px 10px rgba(0,0,0,.18);cursor:pointer">지역·명소 검색</div>
        </div>
    `);
    topEl.prepend(searchWrap);

    const searchPage = el(`
        <div class="ui-searchpage" style="position:fixed;left:0;right:0;top:0;height:100%;background:#fff;display:none;flex-direction:column">
            <div style="padding:12px 12px 8px;display:flex;align-items:center;gap:6px">
                <div style="position:relative;flex:1">
                    <input class="ui-search-input" type="text" placeholder="지역·명소 검색" style="width:100%;height:44px;box-sizing:border-box;background:#f3f4f1;border:none;border-radius:22px;padding:0 84px 0 16px;font:500 15px system-ui;color:#1a1a1a;outline:none">
                    <div class="ui-sp-clear" style="position:absolute;right:46px;top:50%;transform:translateY(-50%);width:28px;height:28px;display:flex;align-items:center;justify-content:center;font:600 18px system-ui;color:rgba(0,0,0,.35);cursor:pointer">×</div>
                    <div class="ui-sp-submit" role="button" aria-label="검색" style="position:absolute;right:5px;top:50%;transform:translateY(-50%);width:34px;height:34px;border-radius:50%;background:#1a1a1a;display:flex;align-items:center;justify-content:center;cursor:pointer"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></div>
                </div>
            </div>
            <div class="ui-search-cats" style="display:flex;flex-wrap:wrap;gap:8px;padding:0 12px 10px"></div>
            <div class="ui-search-results" style="flex:1;overflow-y:auto;border-top:1px solid rgba(0,0,0,.06)"></div>
            <div class="ui-search-cta" style="display:none;padding:10px 12px calc(10px + env(safe-area-inset-bottom));background:#fff;border-top:1px solid rgba(0,0,0,.08)">
                <div class="ui-search-all" style="height:46px;box-sizing:border-box;padding:0 14px;border-radius:12px;background:#1a1a1a;color:#fff;display:flex;align-items:center;justify-content:center;font:600 14px system-ui;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"></div>
            </div>
        </div>
    `);
    uiRoot.appendChild(searchPage);

    const searchInput = searchPage.querySelector(".ui-search-input");
    const searchResultsEl = searchPage.querySelector(".ui-search-results");
    const searchCatsEl = searchPage.querySelector(".ui-search-cats");
    const searchCtaEl = searchPage.querySelector(".ui-search-cta");
    const searchAllBtn = searchPage.querySelector(".ui-search-all");

    // 입력창 줄 같은 고정 영역이나, 내용이 짧아 스크롤할 게 없는 목록을 끌면 페이지째 밀려 내려가서 막음(스크롤되는 목록 안에서만 허용)
    searchPage.addEventListener(
        "touchmove",
        (e) => {
            const scrollable = searchResultsEl.contains(e.target) && searchResultsEl.scrollHeight > searchResultsEl.clientHeight;
            if (!scrollable) e.preventDefault();
        },
        { passive: false }
    );
    let searchRequestId = 0;
    let searchDebounceTimer = null;
    let lastAreaMatches = [];
    let lastItemMatches = [];
    let lastTotal = null;
    let lastQuery = "";

    // 검색 페이지 안에서만 쓰는 필터 — 카테고리("all"이면 전체)와, 지역 바로가기에서 고른 시/도·시군구(null이면 안 고름/시/도 전체).
    // 고르기만 하고 이동하지 않음 — 입력한 검색어와 함께 검색 버튼(또는 Enter)을 눌러야 결과 페이지로 감.
    let searchCat = "all";
    let searchRegionCode = null;
    let searchDistrictCode = null;

    function contentTypeOf(catKey) {
        return catKey === "all" ? null : CATS[catKey].contentTypeId;
    }

    // 카테고리 칩 줄 — 선택/해제식(같은 칩을 다시 누르면 전체). 입력 전·후 모두 보여서 지금 어떤 필터인지 알 수 있음.
    function renderSearchCats() {
        const catHtml = Object.entries(CATS)
            .map(([key, c]) => {
                const on = searchCat === key;
                return `<div class="ui-search-catchip" data-key="${key}" style="display:flex;align-items:center;flex:none;height:34px;box-sizing:border-box;padding:0 14px;border-radius:17px;font:600 13px system-ui;cursor:pointer;white-space:nowrap;border:1px solid ${on ? c.soft : "rgba(0,0,0,.12)"};background:${on ? lighten(c.soft, 0.78) : "#fff"};color:${on ? c.color : "rgba(0,0,0,.65)"}">${c.label}</div>`;
            })
            .join("");
        // 고른 지역이 있으면 필터 칩으로 보여줌(입력 후 결과 화면에서도 지금 어떤 지역으로 좁혀져 있는지 보이게) — ×로 해제.
        // 항상 카테고리 칩 아래 자기 줄에 둠: 같은 줄에 두면 시군구 이름 길이에 따라 칩 줄이 한 줄↔두 줄로 바뀌어 화면이 위아래로 출렁임.
        const area = currentArea();
        const areaHtml = area
            ? `<div style="flex-basis:100%;display:flex"><div class="ui-search-areachip" style="display:flex;align-items:center;gap:6px;height:34px;box-sizing:border-box;padding:0 10px 0 14px;border-radius:17px;font:600 13px system-ui;cursor:pointer;white-space:nowrap;border:1px solid #1a1a1a;color:#1a1a1a">${escapeHtml(area.chipLabel)}<span style="color:rgba(0,0,0,.45);font-size:16px;line-height:1">×</span></div></div>`
            : "";
        searchCatsEl.innerHTML = catHtml + areaHtml;
    }

    // 지금 고른 시/도·시군구 → 결과 페이지에 넘길 {regionCode, districtCode?, label, chipLabel} (고른 게 없으면 null)
    function currentArea() {
        if (searchRegionCode === null) return null;
        let stats;
        try {
            stats = getAreaStats(contentTypeOf(searchCat));
        } catch (err) {
            return null;
        }
        const region = stats.regions.find((r) => r.regionCode === searchRegionCode);
        if (!region) return null;
        const district = searchDistrictCode === null ? null : stats.districts.find((d) => d.regionCode === searchRegionCode && String(d.districtCode) === String(searchDistrictCode));
        const short = REGION_SHORT[region.regionName] || region.regionName;
        return {
            regionCode: region.regionCode,
            districtCode: district ? district.districtCode : undefined,
            label: district ? `${region.regionName} ${district.districtName}` : region.regionName,
            chipLabel: district ? `${short} · ${district.districtName}` : `${short} 전체`,
        };
    }

    // 지역 필터를 해제하고 화면(칩 줄·본문)을 갱신
    function clearAreaFilter() {
        searchRegionCode = null;
        searchDistrictCode = null;
        renderSearchCats();
        const query = searchInput.value.trim();
        if (query) runSearch(query);
        else showSearchHint();
    }

    searchCatsEl.addEventListener("click", (e) => {
        if (e.target.closest(".ui-search-areachip")) {
            clearAreaFilter();
            return;
        }
        const chip = e.target.closest(".ui-search-catchip");
        if (!chip) return;
        searchCat = searchCat === chip.dataset.key ? "all" : chip.dataset.key;
        // 카테고리를 바꾸면 그 카테고리에 없는 시/도·시군구는 선택이 풀림
        if (!currentArea()) {
            searchRegionCode = null;
            searchDistrictCode = null;
        } else if (searchDistrictCode !== null && !currentArea().districtCode) {
            searchDistrictCode = null;
        }
        renderSearchCats();
        const query = searchInput.value.trim();
        clearTimeout(searchDebounceTimer);
        if (query) runSearch(query);
        else showSearchHint();
    });

    // 입력이 비어 있을 때(또는 막 열었을 때) 보이는 화면 — 지역 바로가기: 시/도(각진 칩)를 누르면 그 아래에 시군구(테두리 알약)가 왼쪽 선과 함께 펼쳐지고, 고르면 그 지역 목록 페이지로
    // animateDistricts: 시/도를 눌러 시군구가 막 펼쳐진 경우에만 true — 펼쳐지는 애니메이션을 넣음(카테고리 변경 등 단순 갱신엔 안 넣음)
    function showSearchHint(animateDistricts = false) {
        searchCtaEl.style.display = "none";
        const secHead = (text, cls = "") => `<div class="${cls}" style="padding:16px 14px 8px;font:700 12px system-ui;color:rgba(0,0,0,.5)">${text}</div>`;
        // 시/도 칩(kind "region")은 각지고 굵은 회색 칩(선택되면 검정), 시군구 칩(kind "district")은 테두리만 있는 알약 — 한눈에 구분되게 모양을 다르게 함
        const chip = (kind, cls, attrs, label, count, active = false, delayMs = null) => {
            const look =
                kind === "region"
                    ? `height:34px;border-radius:8px;font-weight:600;${active ? "background:#1a1a1a;color:#fff" : "background:#f3f4f1"}`
                    : `height:32px;border-radius:16px;${active ? "font-weight:600;background:#1a1a1a;color:#fff;border:1px solid #1a1a1a" : "font-weight:400;background:#fff;border:1px solid rgba(0,0,0,.18)"}`;
            return `<span class="${cls}" ${attrs} style="display:inline-flex;align-items:center;gap:5px;box-sizing:border-box;padding:0 13px;margin:0 6px 8px 0;font-size:13px;white-space:nowrap;cursor:pointer;${look}${delayMs === null ? "" : `;animation-delay:${delayMs}ms`}">${label}<span style="font:500 11px system-ui;color:${active ? "rgba(255,255,255,.7)" : "rgba(0,0,0,.45)"}">${count.toLocaleString()}</span></span>`;
        };

        let stats = { regions: [], districts: [] };
        try {
            stats = getAreaStats(contentTypeOf(searchCat));
        } catch (err) {
            console.error("지역 바로가기를 만들지 못했어요:", err);
        }
        const regions = [...stats.regions].sort((a, b) => b.count - a.count);
        if (!regions.length) {
            searchResultsEl.innerHTML = `<div style="padding:40px 14px;font:500 13px system-ui;color:rgba(0,0,0,.4);text-align:center">지역이나 명소 이름을 입력해보세요</div>`;
            return;
        }

        // 고른 시/도가 이 카테고리에 하나도 없으면(카테고리를 바꾼 경우) 선택을 풀음
        const openRegion = regions.find((r) => r.regionCode === searchRegionCode);
        if (!openRegion) {
            searchRegionCode = null;
            searchDistrictCode = null;
        }

        let html =
            secHead("시/도") +
            `<div style="padding:0 14px">${regions
                .map((r) => chip("region", "ui-search-region", `data-code="${escapeHtml(String(r.regionCode))}"`, escapeHtml(REGION_SHORT[r.regionName] || r.regionName), r.count, r === openRegion))
                .join("")}</div>`;

        if (openRegion) {
            // 시군구는 가나다순(찾기 쉽게) — 시/도 칩은 개수순
            const districts = stats.districts.filter((d) => d.regionCode === openRegion.regionCode).sort((a, b) => a.districtName.localeCompare(b.districtName, "ko"));
            // 칩이 위에서부터 차례로 떠오르게 약간씩 지연(너무 길어지지 않게 상한)
            const delay = (i) => (animateDistricts ? Math.min(40 + i * 12, 320) : null);
            html +=
                `<div class="ui-search-district-block${animateDistricts ? " ui-sp-animate" : ""}" style="margin:6px 14px 12px;border-left:3px solid #1a1a1a;padding:2px 0 0 12px">` +
                `<div style="font:600 12px system-ui;color:rgba(0,0,0,.5);padding:6px 0 10px">${escapeHtml(REGION_SHORT[openRegion.regionName] || openRegion.regionName)} · 시군구</div>` +
                chip("district", "ui-search-district-all", "", "전체", openRegion.count, searchDistrictCode === null, delay(0)) +
                districts.map((d, i) => chip("district", "ui-search-district", `data-code="${escapeHtml(String(d.districtCode))}"`, escapeHtml(d.districtName), d.count, String(d.districtCode) === String(searchDistrictCode), delay(i + 1))).join("") +
                `</div>`;
        }
        // 다시 그리면 목록이 잠깐 비었다 채워져서 스크롤 위치가 튈 수 있으니, 시군구를 고르는 등 단순 갱신에선 보던 위치를 그대로 유지함.
        // 시군구가 새로 펼쳐졌을 때만 그 영역이 보이게 스크롤.
        const prevScroll = searchResultsEl.scrollTop;
        searchResultsEl.innerHTML = html;
        if (animateDistricts) searchResultsEl.querySelector(".ui-search-district-block")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        else searchResultsEl.scrollTop = prevScroll;
    }

    // 가상 키보드가 올라오면 실제로 보이는 높이가 줄어드는데 fixed 페이지는 그걸 몰라서, 아래쪽 후보(전체 보기 등)가
    // 키보드 뒤로 숨고 스크롤도 안 되는 것처럼 보임 — 지금 눈에 보이는 영역(visualViewport)에 페이지 크기를 맞춤.
    function fitSearchPage() {
        const vv = window.visualViewport;
        if (!vv || searchPage.style.display === "none") return;
        searchPage.style.top = `${vv.offsetTop}px`;
        searchPage.style.height = `${vv.height}px`;
    }
    window.visualViewport?.addEventListener("resize", fitSearchPage);
    window.visualViewport?.addEventListener("scroll", fitSearchPage);

    function openSearchPage() {
        searchCat = "all";
        searchRegionCode = null;
        searchDistrictCode = null;
        renderSearchCats();
        showSearchHint();
        searchPage.style.display = "flex";
        mapEl.style.visibility = "hidden";
        fitSearchPage();
        searchInput.focus();
    }

    function closeSearchPage() {
        clearTimeout(searchDebounceTimer);
        searchRequestId++; // 아직 오는 중인 검색 결과는 무시
        searchInput.value = "";
        searchInput.blur();
        searchPage.style.display = "none";
        searchPage.style.top = "0";
        searchPage.style.height = "100%";
        mapEl.style.visibility = "";
    }

    searchWrap.querySelector(".ui-search-trigger").addEventListener("click", openSearchPage);
    registerBackLayer({ priority: 10, isOpen: () => searchPage.style.display === "flex", close: closeSearchPage }); // 내비게이션 바 뒤로가기
    searchPage.querySelector(".ui-sp-clear").addEventListener("click", () => {
        clearTimeout(searchDebounceTimer);
        searchRequestId++;
        searchInput.value = "";
        showSearchHint();
        searchInput.focus();
    });

    // 입력어를 포함하는 시/도(최대 2) + 시군구(남은 자리)를 최대 3줄로 — 탭하면 그 지역으로 지도 이동.
    function findAreaMatches(query) {
        // 지역 행은 부가 정보라, 지도 쪽 데이터를 못 읽어도 명소 후보 자체는 떠야 함 — 실패하면 지역 행만 뺌.
        try {
            return buildAreaMatches(query);
        } catch (err) {
            console.error("지역 후보를 만들지 못했어요:", err);
            return [];
        }
    }

    function buildAreaMatches(query) {
        if (searchRegionCode !== null) return []; // 이미 지역을 골랐으면 다른 지역 후보는 안 보여줌
        const stats = getAreaStats(contentTypeOf(searchCat));
        const regionNameByCode = new Map(stats.regions.map((r) => [r.regionCode, r.regionName]));
        const regionRows = stats.regions
            .filter((r) => r.regionName.includes(query))
            .slice(0, 2)
            .map((r) => ({ name: r.regionName, sub: `명소 ${r.count.toLocaleString()}곳`, label: r.regionName, area: { regionCode: r.regionCode } }));
        const districtRows = stats.districts
            .filter((d) => d.districtName.includes(query))
            .sort((a, b) => b.count - a.count)
            .slice(0, 3 - regionRows.length)
            .map((d) => {
                const regionName = regionNameByCode.get(d.regionCode);
                return {
                    name: d.districtName,
                    sub: [regionName, `명소 ${d.count.toLocaleString()}곳`].filter(Boolean).join(" · "),
                    // 결과 페이지는 이름 검색이 아니라 지역 코드로 조회함 — "강릉시"는 색인 때와 검색어 때 형태소가
                    // 다르게 쪼개져 일부만 걸리고, "중구"처럼 여러 시/도에 있는 이름은 섞이기 때문.
                    label: regionName ? `${regionName} ${d.districtName}` : d.districtName,
                    area: { regionCode: d.regionCode, districtCode: d.districtCode },
                };
            });
        return [...regionRows, ...districtRows];
    }

    const PIN_ICON = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#1a1a1a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-6-5.6-6-10a6 6 0 1112 0c0 4.4-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>`;

    function renderSearchResults() {
        if (lastAreaMatches.length === 0 && lastItemMatches.length === 0) {
            searchCtaEl.style.display = "none";
            searchResultsEl.innerHTML = `<div style="padding:40px 14px;font:500 13px system-ui;color:rgba(0,0,0,.4);text-align:center">검색 결과가 없어요</div>`;
            return;
        }
        const areaHtml = lastAreaMatches
            .map(
                (a, i) => `<div class="ui-search-item" data-type="area" data-index="${i}" style="display:flex;align-items:center;gap:10px;padding:10px 14px;cursor:pointer;border-bottom:1px solid rgba(0,0,0,.06)">
                    <div style="width:40px;height:40px;border-radius:12px;background:rgba(0,0,0,.05);display:flex;align-items:center;justify-content:center;flex:none">${PIN_ICON}</div>
                    <div style="flex:1;min-width:0">
                        <div style="font:700 14px system-ui;color:#1a1a1a">${highlight(a.name, lastQuery)}</div>
                        <div style="font:500 11px system-ui;color:rgba(0,0,0,.45);margin-top:2px">${escapeHtml(a.sub)}</div>
                    </div>
                </div>`
            )
            .join("");

        const itemHtml = lastItemMatches
            .map(
                (p, i) => `<div class="ui-search-item" data-type="item" data-index="${i}" style="display:flex;align-items:center;gap:10px;padding:10px 14px;cursor:pointer;border-bottom:1px solid rgba(0,0,0,.06)">
                    ${thumbHtml(p, 56, 12)}
                    <div style="flex:1;min-width:0">
                        <div style="font:700 14px system-ui;color:#1a1a1a">${highlight(p.title, lastQuery)}</div>
                        <div style="display:flex;align-items:center;gap:6px;margin-top:3px">${tagHtml(p)}<span style="font:500 11px system-ui;color:rgba(0,0,0,.45)">${areaAndDistance(p)}</span></div>
                        ${festivalChipHtml(p) || `<div style="font:500 11px system-ui;color:rgba(0,0,0,.45);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(shortAddress(p))}</div>`}
                    </div>
                </div>`
            )
            .join("");

        const sectionHead = (label, right = "") =>
            `<div style="display:flex;justify-content:space-between;align-items:baseline;padding:14px 14px 4px"><span style="font:700 12px system-ui;color:rgba(0,0,0,.5)">${label}</span>${right ? `<span style="font:500 11px system-ui;color:rgba(0,0,0,.45)">${right}</span>` : ""}</div>`;

        searchResultsEl.innerHTML =
            (lastAreaMatches.length ? sectionHead("지역") + areaHtml : "") +
            (lastItemMatches.length ? sectionHead("명소", lastTotal !== null ? `${lastTotal.toLocaleString()}건` : "") + itemHtml : "");

        // 전체 보기 버튼은 목록 밖 맨 아래에 고정(목록이 길어도 늘 보이게)
        if (lastItemMatches.length) {
            searchAllBtn.textContent = `'${lastQuery}' 검색결과 ${lastTotal !== null ? `${lastTotal.toLocaleString()}건 ` : ""}전체 보기`;
            searchCtaEl.style.display = "block";
        } else {
            searchCtaEl.style.display = "none";
        }
    }

    async function fetchJson(path) {
        const res = await apiFetch(path);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
    }

    async function runSearch(query) {
        const requestId = ++searchRequestId;
        const areaMatches = findAreaMatches(query);
        const contentTypeId = contentTypeOf(searchCat);
        const typeQuery = contentTypeId ? `&contentTypeId=${contentTypeId}` : "";
        const area = currentArea();
        const areaQuery = area ? `&regionCode=${area.regionCode}${area.districtCode ? `&districtCode=${area.districtCode}` : ""}` : "";

        // 목록과 전체 건수는 따로 받아옴 — 건수 집계가 실패해도 목록은 보여줌.
        const [itemsResult, countsResult] = await Promise.allSettled([
            fetchJson(`/api/tourism/search?q=${encodeURIComponent(query)}&limit=${DROPDOWN_LIMIT}${typeQuery}${areaQuery}`),
            fetchJson(`/api/tourism/search/counts?q=${encodeURIComponent(query)}${areaQuery}`),
        ]);
        if (itemsResult.status === "rejected") console.error("명소 검색에 실패했어요:", itemsResult.reason);

        if (requestId !== searchRequestId) return; // 그새 검색어가 또 바뀌었으면 이 결과는 무시(레이스 방지)
        lastQuery = query;
        lastAreaMatches = areaMatches;
        lastItemMatches = itemsResult.status === "fulfilled" ? itemsResult.value : [];
        // 건수는 카테고리를 골랐으면 그 카테고리 몫(byType)만
        lastTotal = countsResult.status === "fulfilled" ? (contentTypeId ? (countsResult.value.byType?.[contentTypeId] ?? 0) : countsResult.value.total) : null;
        renderSearchResults();
    }

    searchInput.addEventListener("input", () => {
        const query = searchInput.value.trim();
        clearTimeout(searchDebounceTimer);
        if (!query) {
            searchRequestId++; // 지운 뒤에 늦게 도착한 이전 검색 결과가 다시 뜨지 않게
            showSearchHint();
            return;
        }
        searchDebounceTimer = setTimeout(() => runSearch(query), 300);
    });

    // 검색 실행 — 검색어와 고른 카테고리·시/도·시군구를 한꺼번에 결과 페이지로 넘김. 검색어도 지역도 없으면 서버가 빈 결과를 주니 이동하지 않음.
    function submitSearch() {
        const query = searchInput.value.trim();
        const area = currentArea();
        if (!query && !area) {
            searchInput.focus();
            return;
        }
        const cat = searchCat;
        track("search_submit", { has_query: !!query, category: cat, has_area: !!area }); // 전환 지표(보조) — 검색어 원문은 보내지 않음
        closeSearchPage();
        showResultsPage(query, area, cat);
    }

    searchInput.addEventListener("keydown", (e) => {
        if (e.key !== "Enter") return;
        if (e.isComposing) return; // 한글 마지막 음절 조합이 안 끝난 채 Enter가 눌린 경우 - 여기서 blur()하면 음절이 중복 입력될 수 있어 무시
        submitSearch();
    });
    searchPage.querySelector(".ui-sp-submit").addEventListener("click", submitSearch);
    searchAllBtn.addEventListener("click", submitSearch);

    searchResultsEl.addEventListener("click", (e) => {
        const cat = searchCat; // 닫기 전에 잡아둠(필터는 다음에 열 때 초기화됨)

        // 지역 바로가기: 시/도 — 고르기만 함(다시 누르면 해제). 시군구가 2개 이상이면 아래에 펼쳐서 시군구도 고를 수 있게 함
        const region = e.target.closest(".ui-search-region");
        if (region) {
            const stats = getAreaStats(contentTypeOf(cat));
            const r = stats.regions.find((x) => String(x.regionCode) === region.dataset.code);
            if (!r) return;
            const alreadyOpen = searchRegionCode === r.regionCode;
            searchRegionCode = alreadyOpen ? null : r.regionCode;
            searchDistrictCode = null;
            renderSearchCats();
            const hasDistricts = searchRegionCode !== null && stats.districts.filter((d) => d.regionCode === r.regionCode).length > 1;
            showSearchHint(hasDistricts); // 시군구가 새로 펼쳐질 때만 애니메이션
            return;
        }
        // 시군구 / "전체"(= 시/도 전체) — 고르기만 함(고른 시군구를 다시 누르면 "전체"로)
        const districtAll = e.target.closest(".ui-search-district-all");
        const district = e.target.closest(".ui-search-district");
        if (districtAll || district) {
            searchDistrictCode = districtAll ? null : searchDistrictCode !== null && String(searchDistrictCode) === district.dataset.code ? null : district.dataset.code;
            renderSearchCats();
            showSearchHint();
            return;
        }

        const item = e.target.closest(".ui-search-item");
        if (!item) return;
        const index = Number(item.dataset.index);
        const areaMatch = item.dataset.type === "area" ? lastAreaMatches[index] : null;
        const itemMatch = item.dataset.type === "item" ? lastItemMatches[index] : null;
        closeSearchPage();

        if (areaMatch) showResultsPage("", { ...areaMatch.area, label: areaMatch.label }, cat); // 지역 행: 그 지역의 명소 목록 페이지로(검색어 없이)
        else detailPage.showDetailPage(itemMatch);
    });

    // --- 검색결과 페이지(명소 목록, 리스트형) ---
    const resultsPage = el(`
        <div class="ui-results" style="position:fixed;inset:0;background:#fff;display:none;flex-direction:column">
            <div style="padding:12px 12px 8px;display:flex;align-items:center;gap:6px">
                <div style="position:relative;flex:1">
                    <input class="ui-results-input" type="text" style="width:100%;box-sizing:border-box;background:#f3f4f1;border:none;border-radius:20px;padding:10px 34px 10px 14px;font:500 13px system-ui;color:#1a1a1a;outline:none">
                    <div class="ui-results-clear" style="position:absolute;right:6px;top:50%;transform:translateY(-50%);width:26px;height:26px;display:flex;align-items:center;justify-content:center;font:600 16px system-ui;color:rgba(0,0,0,.35);cursor:pointer">×</div>
                </div>
            </div>
            <div class="ui-results-area" style="display:none;padding:0 14px 8px"></div>
            <div class="ui-results-chips" style="display:flex;gap:6px;padding:0 14px 8px"></div>
            <div style="display:flex;align-items:center;gap:14px;padding:4px 14px 0;border-bottom:1px solid rgba(0,0,0,.08)">
                <div class="ui-results-sorts" style="display:flex;gap:14px"></div>
                <span class="ui-results-count" style="margin-left:auto;font:500 11px system-ui;color:rgba(0,0,0,.45);padding-bottom:8px"></span>
            </div>
            <div class="ui-results-notice" style="display:none;padding:8px 14px;font:600 11px system-ui;color:#c8502f;background:#fff1ec"></div>
            <div class="ui-results-list" style="flex:1;overflow-y:auto;padding-bottom:env(safe-area-inset-bottom)">
                <div class="ui-results-rows"></div>
                <div class="ui-results-footer" style="padding:22px 14px;text-align:center;font:500 12px system-ui;color:rgba(0,0,0,.4)"></div>
            </div>
        </div>
    `);
    uiRoot.appendChild(resultsPage);
    // 맨 아래 배너 광고 — 결과 페이지가 보일 때만 뜸(상세 페이지가 위에 열려 가려지면 뗌). 검색 페이지엔 광고를 두지 않음:
    // 짧게 머물러서 노출 기준을 못 채우고, 키보드·"전체 보기" 버튼과 붙어 있어서.
    attachBannerToPage(resultsPage, { coveredBy: document.querySelector(".ui-detail") });

    const resultsInput = resultsPage.querySelector(".ui-results-input");
    const resultsClearBtn = resultsPage.querySelector(".ui-results-clear");
    const resultsAreaEl = resultsPage.querySelector(".ui-results-area");
    const resultsChipRow = resultsPage.querySelector(".ui-results-chips");
    const resultsSortsEl = resultsPage.querySelector(".ui-results-sorts");
    const resultsCountEl = resultsPage.querySelector(".ui-results-count");
    const resultsNoticeEl = resultsPage.querySelector(".ui-results-notice");
    const resultsListEl = resultsPage.querySelector(".ui-results-list");

    // 검색 페이지와 같음 — 입력창·칩·정렬 줄 같은 고정 영역이나, 내용이 짧아 스크롤할 게 없는 목록을 끌면 페이지째 밀려 내려가서 막음
    resultsPage.addEventListener(
        "touchmove",
        (e) => {
            const scrollable = resultsListEl.contains(e.target) && resultsListEl.scrollHeight > resultsListEl.clientHeight;
            if (!scrollable) e.preventDefault();
        },
        { passive: false }
    );
    const resultsRowsEl = resultsPage.querySelector(".ui-results-rows");
    const resultsFooterEl = resultsPage.querySelector(".ui-results-footer");

    let resultsQuery = "";
    let resultsArea = null; // 지역을 골라 들어왔으면 { regionCode, districtCode?, label } — 이름이 아니라 코드로 조회(검색어와 함께 쓸 수 있음)
    let resultCounts = null; // { total, byType: {"12": n, ...} }
    // "카테고리|정렬" → { items, loading, done, failed, sorted, visible, rendered }
    // 카테고리·정렬마다 서버에서 따로 이어받음(이름순·관련도순은 서버 정렬 + 페이지, 가까운순은 전체를 받아 기기에서 정렬).
    const stores = new Map();
    let renderedResultItems = [];
    let activeResultCat = "all";
    let sortKey = "relevance";
    let resultsRequestId = 0;
    let favoriteIds = new Set();
    let noticeTimer = null;

    function showNotice(text) {
        resultsNoticeEl.textContent = text;
        resultsNoticeEl.style.display = "block";
        clearTimeout(noticeTimer);
        noticeTimer = setTimeout(() => (resultsNoticeEl.style.display = "none"), 2500);
    }

    function chipCounts() {
        if (!resultCounts) return null;
        const by = resultCounts.byType;
        return {
            all: resultCounts.total,
            tourist: by[CATS.tourist.contentTypeId] ?? 0,
            culture: by[CATS.culture.contentTypeId] ?? 0,
            festival: by[CATS.festival.contentTypeId] ?? 0,
        };
    }

    function categoryTotal(catKey) {
        const counts = chipCounts();
        return counts ? counts[catKey] : null;
    }

    function storeKey() {
        return `${activeResultCat}|${sortKey}`;
    }

    function activeStore() {
        return stores.get(storeKey());
    }

    // 지역 목록 조회엔 검색어가 없어서 "관련도순"이 의미 없음 — 이름순·가까운순만 보여줌
    function availableSorts() {
        return resultsArea && !resultsQuery ? SORTS.filter((s) => s.key !== "relevance") : SORTS;
    }

    function renderResultsChips() {
        renderChipsInto(
            resultsChipRow,
            activeResultCat,
            (key) => {
                activeResultCat = key;
                renderResultsChips();
                selectView();
            },
            chipCounts()
        );
    }

    function renderSorts() {
        resultsSortsEl.innerHTML = availableSorts()
            .map((s) => {
                const active = s.key === sortKey;
                return `<span class="ui-results-sort" data-key="${s.key}" style="font:600 12px system-ui;cursor:pointer;padding-bottom:8px;${active ? "color:#1a1a1a;border-bottom:2px solid #1a1a1a" : "color:rgba(0,0,0,.45);border-bottom:2px solid transparent"}">${s.label}</span>`;
            })
            .join("");
    }

    function orderedItems(store) {
        if (sortKey !== "distance") return store.items;
        // 다 받기 전엔 정렬 결과를 캐싱하면 안 됨(빈 배열이 굳어서 이후에도 안 보이는 문제가 있었음)
        if (!store.done) return store.items;
        if (!store.sorted) {
            const me = getMyLocation();
            store.sorted = me
                ? store.items
                      .map((p) => [p, haversineKm(me.lat, me.lng, p.mapY, p.mapX)])
                      .sort((a, b) => a[1] - b[1])
                      .map(([p]) => p)
                : store.items;
        }
        return store.sorted;
    }

    function rowHtml(p, index) {
        return placeRowHtml(p, {
            attrs: `data-index="${index}"`,
            itemClass: "ui-results-item",
            heartClass: "ui-results-heart",
            titleHtml: highlight(p.title, resultsQuery),
            areaText: areaAndDistance(p),
            favorite: favoriteIds.has(p.contentId),
        });
    }

    function updateCount() {
        const total = categoryTotal(activeResultCat);
        if (total === null) {
            resultsCountEl.textContent = "";
            return;
        }
        let text = `${total.toLocaleString()}건`;
        if (sortKey === "distance" && total > DISTANCE_MAX_ITEMS) text += ` · 상위 ${DISTANCE_MAX_ITEMS.toLocaleString()}건 기준`;
        resultsCountEl.textContent = text;
    }

    function renderFooter() {
        const store = activeStore();
        let text = "";
        if (!store || store.loading) text = sortKey === "distance" ? "가까운순 정렬을 위해 불러오는 중…" : "불러오는 중…";
        else if (store.failed) text = "결과를 불러오지 못했어요";
        else if (store.items.length === 0) text = "검색 결과가 없어요";
        resultsFooterEl.textContent = text;
        resultsFooterEl.style.padding = store && !store.loading && store.items.length === 0 ? "40px 14px" : "22px 14px";
    }

    // 지금 보이는 목록(카테고리·정렬)에서 아직 그리지 않은 행만 뒤에 덧붙임
    function syncRows() {
        const store = activeStore();
        updateCount();
        if (store) {
            const ordered = orderedItems(store);
            renderedResultItems = ordered;
            // 가까운순은 전체를 이미 갖고 있어서 화면엔 PAGE_SIZE씩만 늘려가며 그림(수천 개 사진을 한꺼번에 안 불러오게)
            const target = sortKey === "distance" ? Math.min(store.visible, ordered.length) : ordered.length;
            if (target > store.rendered) {
                resultsRowsEl.insertAdjacentHTML("beforeend", ordered.slice(store.rendered, target).map((p, i) => rowHtml(p, store.rendered + i)).join(""));
                store.rendered = target;
            }
        }
        renderFooter();
        setTimeout(maybeLoadMore, 0); // 한 화면이 안 채워졌으면 바로 이어서 불러옴
    }

    // 탭·정렬 전환, 새 검색 — 행을 비우고 처음부터 다시 그림
    function renderResultsList() {
        resultsRowsEl.innerHTML = "";
        const store = activeStore();
        if (store) store.rendered = 0;
        resultsListEl.scrollTop = 0;
        syncRows();
    }

    function selectView() {
        renderResultsList();
        if (!activeStore()) loadMore();
    }

    function resultsParams() {
        const params = new URLSearchParams();
        if (resultsQuery) params.set("q", resultsQuery);
        if (resultsArea) {
            params.set("regionCode", resultsArea.regionCode);
            if (resultsArea.districtCode) params.set("districtCode", resultsArea.districtCode);
        }
        return params;
    }

    function pageUrl(catKey, offset, limit, sort) {
        const typeQuery = catKey === "all" ? "" : `&contentTypeId=${CATS[catKey].contentTypeId}`;
        return `/api/tourism/search?${resultsParams()}&limit=${limit}&offset=${offset}&sort=${sort}${typeQuery}`;
    }

    // 가까운순: 서버 순서(관련도)대로 청크를 모두 받은 뒤 기기에서 거리순으로 정렬 — 내 위치는 서버로 안 나감
    async function loadAllForDistance(store, catKey) {
        const total = categoryTotal(catKey);
        let items = await fetchJson(pageUrl(catKey, 0, DISTANCE_FETCH_CHUNK, "relevance"));
        if (items.length === DISTANCE_FETCH_CHUNK) {
            if (total !== null) {
                const offsets = [];
                for (let o = DISTANCE_FETCH_CHUNK; o < Math.min(total, DISTANCE_MAX_ITEMS); o += DISTANCE_FETCH_CHUNK) offsets.push(o);
                const rest = await Promise.all(offsets.map((o) => fetchJson(pageUrl(catKey, o, DISTANCE_FETCH_CHUNK, "relevance"))));
                items = items.concat(...rest);
            } else {
                // 건수 집계가 아직/실패한 경우 — 순차로 받다가 끝 페이지에서 멈춤
                for (let o = DISTANCE_FETCH_CHUNK; o < DISTANCE_MAX_ITEMS; o += DISTANCE_FETCH_CHUNK) {
                    const page = await fetchJson(pageUrl(catKey, o, DISTANCE_FETCH_CHUNK, "relevance"));
                    items = items.concat(page);
                    if (page.length < DISTANCE_FETCH_CHUNK) break;
                }
            }
        }
        // 서버가 offset을 무시하는 구버전이면 같은 묶음이 여러 번 와서 항목이 중복되므로 contentId로 걸러냄
        store.items = [...new Map(items.map((p) => [p.contentId, p])).values()];
        store.done = true;
    }

    // 현재 보는 목록(카테고리·정렬)의 다음 묶음을 서버에서 받아옴 — 스크롤이 끝에 닿으면 maybeLoadMore가 호출함
    async function loadMore() {
        const key = storeKey();
        const catKey = activeResultCat;
        const sort = sortKey;
        let store = stores.get(key);
        if (!store) {
            store = { items: [], loading: false, done: false, failed: false, sorted: null, visible: PAGE_SIZE, rendered: 0 };
            stores.set(key, store);
        }
        if (store.loading || store.done) return;

        store.loading = true;
        renderFooter();
        const requestId = resultsRequestId;
        try {
            if (sort === "distance") {
                await loadAllForDistance(store, catKey);
            } else {
                const page = await fetchJson(pageUrl(catKey, store.items.length, PAGE_SIZE, sort));
                // 서버가 offset을 무시하면 같은 묶음이 또 와서 중복되므로 이미 가진 항목은 빼고, 새로 들어온 게 없으면 끝으로 봄
                const seen = new Set(store.items.map((p) => p.contentId));
                const fresh = page.filter((p) => !seen.has(p.contentId));
                store.items.push(...fresh);
                const total = categoryTotal(catKey);
                if (fresh.length === 0 || page.length < PAGE_SIZE || (total !== null && store.items.length >= total)) store.done = true;
            }
        } catch (err) {
            console.error("검색 결과를 불러오지 못했어요:", err);
            store.done = true; // 같은 실패를 스크롤마다 되풀이하지 않게 멈춤
            store.failed = true;
        }
        store.loading = false;
        if (requestId !== resultsRequestId) return; // 그새 다른 검색어로 또 제출했으면 이 결과는 무시(레이스 방지)
        if (key === storeKey()) syncRows();
    }

    function maybeLoadMore() {
        if (resultsPage.style.display === "none") return;
        const nearBottom = resultsListEl.scrollTop + resultsListEl.clientHeight >= resultsListEl.scrollHeight - 400;
        if (!nearBottom) return;
        const store = activeStore();
        if (!store) return;
        if (sortKey === "distance") {
            if (store.visible < orderedItems(store).length) {
                store.visible += PAGE_SIZE;
                syncRows();
            }
            return;
        }
        loadMore();
    }
    resultsListEl.addEventListener("scroll", maybeLoadMore, { passive: true });

    resultsListEl.addEventListener("click", async (e) => {
        const row = e.target.closest(".ui-results-item");
        if (!row) return;
        const p = renderedResultItems[Number(row.dataset.index)];

        const heart = e.target.closest(".ui-results-heart");
        if (!heart) {
            detailPage.showDetailPage(p);
            return;
        }
        const nowFav = await toggleFavorite(p);
        if (nowFav) favoriteIds.add(p.contentId);
        else favoriteIds.delete(p.contentId);
        heart.textContent = nowFav ? "♥" : "♡";
        heart.style.color = nowFav ? "#e8735c" : "rgba(0,0,0,.3)";
        onFavoriteToggled?.();
    });

    // 즐겨찾기 목록이 목록보다 늦게 도착했을 때, 이미 그려진 하트를 맞춤
    function refreshHearts() {
        resultsRowsEl.querySelectorAll(".ui-results-item").forEach((row) => {
            const p = renderedResultItems[Number(row.dataset.index)];
            const heart = row.querySelector(".ui-results-heart");
            if (!p || !heart) return;
            const fav = favoriteIds.has(p.contentId);
            heart.textContent = fav ? "♥" : "♡";
            heart.style.color = fav ? "#e8735c" : "rgba(0,0,0,.3)";
        });
    }

    resultsSortsEl.addEventListener("click", async (e) => {
        const tab = e.target.closest(".ui-results-sort");
        if (!tab || tab.dataset.key === sortKey) return;
        if (tab.dataset.key === "distance" && !getMyLocation()) {
            const location = await requestLocation();
            if (!location) {
                showNotice("가까운순으로 보려면 위치 권한이 필요해요");
                return;
            }
        }
        sortKey = tab.dataset.key;
        renderSorts();
        selectView();
    });

    // 지역을 골라 들어온 결과면 입력창 아래에 그 지역을 칩으로 보여줌 — 검색어가 함께 있으면 ×로 지역만 풀고 다시 검색할 수 있음
    function renderResultsArea() {
        if (!resultsArea) {
            resultsAreaEl.style.display = "none";
            return;
        }
        resultsAreaEl.innerHTML = `<span class="ui-results-areachip" style="display:inline-flex;align-items:center;gap:6px;height:30px;box-sizing:border-box;padding:0 ${resultsQuery ? 10 : 14}px 0 14px;border-radius:15px;border:1px solid #1a1a1a;font:600 12px system-ui;color:#1a1a1a;${resultsQuery ? "cursor:pointer" : ""}">${escapeHtml(resultsArea.label)}${resultsQuery ? `<span style="color:rgba(0,0,0,.45);font-size:15px;line-height:1">×</span>` : ""}</span>`;
        resultsAreaEl.style.display = "block";
    }
    resultsAreaEl.addEventListener("click", () => {
        if (!resultsArea || !resultsQuery) return;
        showResultsPage(resultsQuery, null, activeResultCat);
    });

    async function showResultsPage(query, area = null, cat = "all") {
        const requestId = ++resultsRequestId;
        resultsQuery = query;
        resultsArea = area;
        resultsInput.value = query;
        renderResultsArea();
        resultCounts = null;
        stores.clear();
        activeResultCat = cat; // 검색 페이지에서 고른 카테고리로 시작(결과 페이지 칩에서 바꿀 수 있음)
        sortKey = area && !query ? "name" : "relevance"; // 검색어가 없는 지역 목록엔 관련도순이 의미 없어서 이름순
        resultsNoticeEl.style.display = "none";
        renderResultsChips();
        renderSorts();
        resultsPage.style.display = "flex";
        mapEl.style.visibility = "hidden"; // 지도(네이버 로고·저작권 텍스트 포함)를 확실히 감춤
        selectView(); // 첫 묶음 받기 시작

        const [countsResult] = await Promise.allSettled([
            fetchJson(`/api/tourism/search/counts?${resultsParams()}`),
            getFavorites().then((list) => {
                favoriteIds = new Set(list.map((f) => f.contentId));
                if (requestId === resultsRequestId) refreshHearts();
            }),
        ]);
        if (requestId !== resultsRequestId) return;
        if (countsResult.status === "fulfilled") {
            resultCounts = countsResult.value;
            renderResultsChips();
            updateCount();
        }
    }

    // 결과 페이지 안에서 검색어를 고쳐 다시 검색 — 골라둔 지역은 유지(지역 칩의 ×로 해제)
    resultsInput.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.isComposing) return;
        const query = resultsInput.value.trim();
        if (!query && !resultsArea) return;
        resultsInput.blur();
        showResultsPage(query, resultsArea, activeResultCat);
    });
    resultsClearBtn.addEventListener("click", () => {
        resultsInput.value = "";
        resultsInput.focus();
    });

    function hideResultsPage() {
        resultsPage.style.display = "none";
        mapEl.style.visibility = "";
    }
    registerBackLayer({ priority: 20, isOpen: () => resultsPage.style.display === "flex", close: hideResultsPage }); // 내비게이션 바 뒤로가기

    return { hideResultsPage };
}
