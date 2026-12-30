// 줌 레벨별 지도 오버레이 UI — 후보 1a "미니멀 라이트" 스타일 구현.
// 뱃지/클러스터/핀 전부 mapidia_back API로 연동됨(목업 데이터 없음).
// 검색·상세페이지·코스설정은 각각 search.js/detailPage.js/coursePlanner.js로 분리돼 있고, 이 파일은 지도 자체(레이어·필터·지도 위 버튼)만 담당.

import { el } from "./dom.js";
import { CATS, CONTENT_TYPE_TO_CAT, catStyle, lighten, renderChipsInto } from "./categories.js";
import { getFavorites } from "./favoritesStore.js";
import { initCoursePlanner } from "./coursePlanner.js";
import { initDetailPage, fetchDetail } from "./detailPage.js";
import { initSearch } from "./search.js";
import { initViewportList } from "./viewportList.js";
import { apiFetch } from "./userApi.js";
import { districtInfo, regionName } from "./regionLookup.js";
import { loadTourismItems } from "./tourismCache.js";
import { hideRetryNotice, showRetryNotice } from "./toast.js";
import Supercluster from "supercluster";
import { ADMIN_MAX_ZOOM, CLUSTER_MAX_ZOOM, MY_LOCATION_ZOOM } from "./zoomLevels.js";
import { getCurrentLocation } from "@apps-in-toss/web-framework";

// 시/도 뱃지 — 이름(굵은 텍스트) + 개수(검정 알약 칩)를 나란히 붙인 알약 모양.
function adminIconHtml(a) {
    return `<div style="transform:translate(-50%,-50%);height:38px;box-sizing:border-box;padding:0 7px 0 13px;border-radius:19px;background:#fff;border:1px solid #d3d7de;box-shadow:0 2px 6px rgba(22,24,29,.14);display:flex;align-items:center;gap:8px;white-space:nowrap;cursor:pointer">
        <span style="font:700 13px system-ui;color:#16181d">${a.regionName}</span>
        <span style="min-width:24px;height:24px;box-sizing:border-box;padding:0 8px;border-radius:12px;background:#16181d;color:#fff;display:flex;align-items:center;justify-content:center;font:700 12px system-ui">${a.count}</span>
    </div>`;
}

// 즐겨찾기 목록을 볼 때 나머지 클러스터·핀을 얼마나 흐리게 할지(1이면 그대로). 마커 기본 톤이 이미 연해서 너무 낮추면 안 보임.
const DIM_OPACITY = 0.45;

// 클러스터가 지도 위 지명(라벨)을 가리지 않게, 원 배경색에 거는 투명도(1이면 불투명, 낮을수록 지도가 더 비침). 테두리·숫자는 투명하게 안 함.
const CLUSTER_OPACITY = 0.55;

// 클러스터 — 원 한 겹, 개수 자릿수에 따라 S/M/L 크기. 선택이라는 게 없어서 늘 연한 톤: 연한 배경 + 카테고리 색 테두리 + 진한 색 숫자.
// 요소 전체가 아니라 배경색에만 알파를 줘서(rgba), 테두리와 숫자는 또렷하게 남김.
// naver.maps.Marker엔 setOpacity가 없어서, 흐리게 표시해야 할 때(dimmed) 마크업 자체에 opacity를 넣어야 함.
function clusterIconHtml(count, cat, dimmed) {
    const tier = count < 10 ? { size: 38, font: 15 } : count < 100 ? { size: 50, font: 18 } : { size: 64, font: 22 };
    const dimStyle = dimmed ? `opacity:${DIM_OPACITY};` : "";
    // 즐겨찾기 보기(dimmed)일 땐 이미 통째로 DIM_OPACITY만큼 흐려서, 배경 투명도까지 곱하면 너무 흐려져 안 보임 — 그땐 생략.
    const bgAlpha = dimmed ? 1 : CLUSTER_OPACITY;
    const bg = lighten(cat.soft, 0.78).replace("rgb(", "rgba(").replace(")", `,${bgAlpha})`);
    return `<div style="transform:translate(-50%,-50%);${dimStyle}position:relative;width:${tier.size}px;height:${tier.size}px;cursor:pointer">
        <div style="position:absolute;inset:0;box-sizing:border-box;border-radius:50%;background:${bg};border:1px solid ${lighten(cat.color, 0.35)};box-shadow:0 3px 8px rgba(22,24,29,.16)"></div>
        <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:${cat.color};font:700 ${tier.font}px system-ui">${count}</div>
    </div>`;
}

// 핀 — 기본은 연한 카테고리 색 물방울 모양, 선택되면 진한 색으로 커지고(중앙에 카테고리 아이콘) 위에 이름 라벨(꼬리 달림)이 붙음.
// 라벨 오른쪽 끝의 화살표는 "한 번 더 누르면 상세 페이지로 간다"는 표시(실제 이동은 핀·라벨 어디를 눌러도 됨).
// selected일 때 p.title이 아직 없으면(이름 조회 중) 라벨 없이 커진 핀만 보임.
function pinIconHtml(p, selected, dimmed) {
    const cat = catStyle(CONTENT_TYPE_TO_CAT[p.contentTypeId]);
    const w = selected ? 38 : 26;
    const h = selected ? 48 : 33;
    const dimStyle = dimmed ? `opacity:${DIM_OPACITY};` : "";
    const dotIcon = selected ? `<svg width="10" height="10" viewBox="0 0 12 12" style="display:block" fill="#fff">${cat.icon}</svg>` : "";
    const goIcon = `<span style="display:flex;align-items:center;justify-content:center;width:20px;height:20px;flex-shrink:0;margin-left:2px;border-radius:50%;background:rgba(255,255,255,.2)"><svg width="10" height="10" viewBox="0 0 12 12" style="display:block" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 2 L8.5 6 L4.5 10"/></svg></span>`;
    const label = selected && p.title
        ? `<div style="display:flex;flex-direction:column;align-items:center;margin-bottom:4px">
            <div style="pointer-events:auto;height:34px;box-sizing:border-box;max-width:240px;padding:0 7px 0 8px;border-radius:17px;background:#16181d;box-shadow:0 6px 14px rgba(22,24,29,.35);display:flex;align-items:center;gap:6px;font:700 13px system-ui;color:#fff;white-space:nowrap">
                <span style="display:flex;align-items:center;justify-content:center;width:20px;height:20px;flex-shrink:0;border-radius:50%;background:${cat.color};border:2px solid #fff">${dotIcon}</span><span style="overflow:hidden;text-overflow:ellipsis">${p.title}</span>${goIcon}
            </div>
            <div style="pointer-events:auto;width:10px;height:10px;background:#16181d;transform:rotate(45deg);margin-top:-6px"></div>
        </div>`
        : "";
    const centerR = selected ? 10 : 7.5;
    const centerIcon = selected ? `<g transform="translate(15.4 14.4) scale(1.1)" fill="${cat.color}">${cat.icon}</g>` : "";
    // 바깥 상자(라벨 폭 × 라벨+핀 높이)는 보이는 모양보다 커서(라벨이 핀보다 넓으면 핀 양옆 빈 곳까지 눌림) 자체는 터치를 받지 않게 하고,
    // 라벨 알약과 핀 모양(물방울) 위에서만 터치를 받게 함 — 터치 영역이 눈에 보이는 크기와 같아짐.
    return `<div data-content-id="${p.contentId}" style="pointer-events:none;transform:translate(-50%,-100%);${dimStyle}display:flex;flex-direction:column;align-items:center;cursor:pointer">
        ${label}
        <svg width="${w}" height="${h}" viewBox="0 0 44 56" style="display:block;overflow:visible;pointer-events:none;filter:drop-shadow(0 3px 4px rgba(22,24,29,.3))">
            <g pointer-events="visiblePainted">
                <path d="M22 2 C11.4 2 3 10.4 3 21 C3 34.5 22 54 22 54 C22 54 41 34.5 41 21 C41 10.4 32.6 2 22 2 Z" fill="${selected ? cat.color : cat.soft}" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>
                <circle cx="22" cy="21" r="${centerR}" fill="#fff"/>
                ${centerIcon}
            </g>
        </svg>
    </div>`;
}

function myLocationIconHtml() {
    return `<div style="transform:translate(-50%,-50%);width:16px;height:16px;border-radius:50%;background:#ea4335;border:3px solid #fff;box-shadow:0 0 0 2px rgba(234,67,53,.35),0 1px 4px rgba(0,0,0,.3)"></div>`;
}

export function initZoomUI(map) {
    const uiRoot = document.getElementById("ui-root");

    // 마커 zIndex 기준 — 숫자가 클수록 위에 그려짐. 즐겨찾기는 클러스터·핀보다 항상 위,
    // 선택된 핀은 즐겨찾기보다도 위(지금 보고 있는 게 가장 중요하므로).
    const DEFAULT_Z = 10;
    const FAVORITE_Z = 500;
    const SELECTED_Z = 1000;

    // 지도 위 동그란 버튼(즐겨찾기·코스 설정·내 위치) 공통 모양 — 크기는 검색창 높이(48px), 그림자도 검색창과 같게 맞춤.
    // 가장자리 여백(12px)도 검색창 좌우 여백과 같아서 버튼과 검색창의 좌우 끝이 나란히 정렬됨.
    const FAB_STYLE = "width:48px;height:48px;border-radius:50%;box-shadow:0 2px 10px rgba(0,0,0,.18);display:flex;align-items:center;justify-content:center;cursor:pointer";

    // --- 즐겨찾기 지도 표시 + 코스 설정 진입 버튼 ---
    const mapActions = el(`
        <div class="ui-map-actions" style="position:fixed;left:12px;bottom:28px;display:flex;flex-direction:column;gap:8px">
            <div class="ui-fav-toggle-btn" style="${FAB_STYLE};background:#fff;font:600 24px system-ui;color:#e8735c">♡</div>
            <div class="ui-course-btn" role="button" aria-label="코스 설정" style="${FAB_STYLE};background:#fff">
                <svg width="30" height="30" viewBox="0 0 44 44" style="display:block" fill="none">
                    <path d="M12.5 11 C23 8 12 26 23.5 19" stroke="#1a1a1a" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="0.1 4.6"/>
                    <circle cx="8" cy="8" r="4.6" fill="#fff" stroke="#3d7fe0" stroke-width="3.2"/>
                    <path d="M32 43 C32 43 23 34.5 23 27 A9 9 0 0 1 41 27 C41 34.5 32 43 32 43 Z" fill="#e8735c"/>
                    <circle cx="32" cy="27" r="3.6" fill="#fff"/>
                </svg>
            </div>
        </div>
    `);
    uiRoot.appendChild(mapActions);

    let showingFavorites = false;
    let favoriteMarkers = [];

    // 즐겨찾기 마커 — 이름이 항상 보이는 하트 라벨(개수가 적어서 선택 없이도 바로 알아볼 수 있게).
    function favPinIconHtml(f) {
        const heart = `<path d="M6 10.8 C1 7.3 0.6 4.2 2.3 2.7 C3.8 1.4 5.4 2.0 6 3.5 C6.6 2.0 8.2 1.4 9.7 2.7 C11.4 4.2 11 7.3 6 10.8 Z"/>`;
        return `<div style="transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center;cursor:pointer">
            <div style="height:34px;box-sizing:border-box;max-width:220px;padding:0 12px 0 5px;border-radius:17px;background:#fff;border:2px solid #d6336c;box-shadow:0 3px 8px rgba(22,24,29,.2);display:flex;align-items:center;gap:6px;font:700 13px system-ui;color:#16181d;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
                <span style="display:flex;align-items:center;justify-content:center;width:22px;height:22px;flex-shrink:0;border-radius:50%;background:#d6336c"><svg width="12" height="12" viewBox="0 0 12 12" style="display:block" fill="#fff">${heart}</svg></span>${f.title}
            </div>
            <div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:7px solid #d6336c;margin-top:-1px"></div>
        </div>`;
    }

    let favMarkersRequestId = 0;

    async function applyFavoriteMarkers() {
        const requestId = ++favMarkersRequestId;
        favoriteMarkers.forEach((m) => m.setMap(null));
        favoriteMarkers = [];
        if (!showingFavorites) return;
        const favs = await getFavorites();
        if (requestId !== favMarkersRequestId) return; // 그새 토글이 또 바뀌었으면 이 결과는 무시(레이스 방지)
        favoriteMarkers = favs.map((f) => {
            const marker = new naver.maps.Marker({
                position: new naver.maps.LatLng(f.mapY, f.mapX),
                icon: { content: favPinIconHtml(f) },
                map,
                zIndex: FAVORITE_Z, // 클러스터·핀보다 항상 위
            });
            naver.maps.Event.addListener(marker, "click", () => detailPage.showDetailPage(f));
            return marker;
        });
    }

    // 즐겨찾기 목록을 볼 때 나머지 클러스터·핀을 흐리게(DIM_OPACITY) 만들어서 즐겨찾기가 도드라지게 함.
    // naver.maps.Marker엔 setOpacity가 없어서(setIcon만 됨) 흐림 여부를 바꾸려면 아이콘 마크업 자체를
    // 다시 그려야 함 — 제일 간단한 방법은 지금 화면에 있는 클러스터·핀을 지우고 refreshPoints로 다시 그리는 것.
    function refreshDimming() {
        pointMarkers.forEach((m) => m.setMap(null));
        pointMarkers.clear();
        if (getMode() === "points") refreshPoints();
        // 다시 그리면서 선택된 핀도 새로 만들어졌는데, 그 과정에 쓰는 원본 데이터엔 title이 없어서
        // 라벨이 잠깐 사라짐 — 이미 조회해둔 selectedItem.title이 있으면 그걸로 바로 복구.
        if (selectedItem?.title && selectedMarker) {
            selectedMarker.setIcon({ content: pinIconHtml(selectedItem, true, showingFavorites) });
        }
    }

    const favToggleBtn = mapActions.querySelector(".ui-fav-toggle-btn");
    favToggleBtn.addEventListener("click", () => {
        showingFavorites = !showingFavorites;
        favToggleBtn.textContent = showingFavorites ? "♥" : "♡";
        favToggleBtn.style.background = showingFavorites ? "#e8735c" : "#fff";
        favToggleBtn.style.color = showingFavorites ? "#fff" : "#e8735c";
        applyFavoriteMarkers();
        refreshDimming();
        refreshViewportList(); // 즐겨찾기 보기 중엔 "이 화면 명소" 알약을 숨김
    });

    // --- 내 위치로 이동(순수 프론트 기능 — 좌표를 백엔드로 절대 전송하지 않음, 지도 이동+마커 표시만 함) ---
    // 아이콘은 지도 핀과 같은 물방울 모양 + 발밑에 옅은 원("여기" 느낌).
    const locateBtn = el(`
        <div class="ui-locate-btn" style="${FAB_STYLE};position:fixed;right:12px;bottom:28px;background:#fff">
            <svg width="24" height="33" viewBox="0 0 44 60" style="display:block">
                <ellipse cx="22" cy="56" rx="12" ry="3.4" fill="#3d7fe0" opacity=".22"/>
                <path d="M22 2 C11.4 2 3 10.4 3 21 C3 34.5 22 54 22 54 C22 54 41 34.5 41 21 C41 10.4 32.6 2 22 2 Z" fill="#3d7fe0"/>
                <circle cx="22" cy="21" r="8" fill="#fff"/>
            </svg>
        </div>
    `);
    uiRoot.appendChild(locateBtn);

    let myLocationMarker = null;
    let myLocationRequestId = 0;
    let myLatLng = null; // 마지막으로 알아낸 내 위치 — 검색 결과의 거리 표시·가까운순 정렬에 씀(백엔드로는 안 보냄)

    // 지도 이동 없이 위치만 알아냄(검색의 "가까운순"용). 권한 거부 등이면 null.
    async function requestLocation() {
        try {
            const { coords } = await getCurrentLocation({ accuracy: 3 });
            myLatLng = { lat: coords.latitude, lng: coords.longitude };
        } catch (err) {
            console.warn("내 위치를 가져오지 못했어요(권한 거부 등):", err);
        }
        return myLatLng;
    }

    async function goToMyLocation() {
        const requestId = ++myLocationRequestId;
        let location;
        try {
            // getCurrentLocation()이 권한 확인·요청까지 내부에서 처리함 — 거부되면 에러를 던짐(별도 getPermission 호출 불필요).
            // accuracy: 3 = Balanced(오차 수백 미터 이내) — 이 SDK 버전엔 Accuracy enum이 export 안 돼서 숫자를 그대로 씀.
            location = await getCurrentLocation({ accuracy: 3 });
        } catch (err) {
            console.warn("내 위치를 가져오지 못했어요(권한 거부 등 — 조용히 무시하고 나머지 기능은 그대로 둠):", err);
            return;
        }
        if (requestId !== myLocationRequestId) return; // 응답 오는 사이 또 눌렀으면 이 결과는 무시(레이스 방지)

        const { latitude, longitude } = location.coords;
        myLatLng = { lat: latitude, lng: longitude };
        const position = new naver.maps.LatLng(latitude, longitude);
        map.morph(position, MY_LOCATION_ZOOM); // 이동 — idle 이벤트가 자동으로 뒤따라와서 그 위치 기준으로 다시 그려줌

        if (myLocationMarker) myLocationMarker.setMap(null);
        myLocationMarker = new naver.maps.Marker({
            position,
            icon: { content: myLocationIconHtml() },
            map,
            zIndex: 200, // 카테고리 핀보다 위에 그려지게
        });
    }

    locateBtn.addEventListener("click", goToMyLocation);

    // --- 상단 바(카테고리 필터 칩) — 검색창은 search.js가 이 컨테이너 맨 앞에 끼워넣음 ---
    const top = el(`
        <div class="ui-top" style="position:fixed;top:0;left:0;right:0;padding:14px 12px 8px;display:flex;flex-direction:column;gap:8px">
            <div class="ui-chips" style="display:flex;gap:8px;overflow-x:auto;margin:0 -6px;padding:2px 6px 8px"></div>
        </div>
    `);
    uiRoot.appendChild(top);

    const chipRow = top.querySelector(".ui-chips");
    let activeCat = "all";

    // 뱃지·클러스터 API 호출에 실어 보낼 contentTypeId 쿼리 조각("all"이면 생략 = 전체 합산)
    function categoryQuery() {
        return activeCat === "all" ? "" : `contentTypeId=${CATS[activeCat].contentTypeId}`;
    }

    // 칩은 선택/해제식 — 같은 칩을 다시 누르면 해제(= 필터 없음 "all"). 칩이 없는 "all"이 곧 "아무것도 선택 안 됨".
    function renderChips() {
        renderChipsInto(chipRow, activeCat, (key) => {
            activeCat = activeCat === key ? "all" : key;
            renderChips();
            // 시/도 뱃지는 카테고리별 개수가 달라지니 재조회 — 지금 화면에 안 보이는 단계(클러스터·핀)에서 눌러도 해둬야
            // 나중에 줌아웃했을 때 이전 카테고리 숫자가 그대로 남아 있지 않음.
            fetchRegions();
            // 클러스터+핀은 카테고리별로 미리 만들어둔 인덱스로 현재 화면 기준으로 다시 그리기만 하면 됨(네트워크 없음).
            if (getMode() === "points") refreshPoints();
            // 열려 있던 "이 화면 명소" 목록은 옛 카테고리 기준이라 닫고, 알약은 새 카테고리로 다시 셈.
            viewportList.close();
            refreshViewportList();
        }, null, { showAll: false, large: true });
    }
    renderChips();

    // --- 화면 안 명소 목록(알약 버튼 + 3단 시트) ---
    // DOM상 아래의 상세·검색 결과 페이지보다 먼저 붙여야 그 전체화면 페이지들이 목록 위에 덮임.
    // 시트가 열리면 시트에 가려지는 ♡·코스설정·내 위치 버튼을 시트 위로 올림(닫히면 원위치).
    // 시트가 "크게"일 땐 버튼을 올릴 자리가 상단 바와 겹쳐서 아예 숨김.
    function shiftMapButtons(sheetPx, stage) {
        const bottom = sheetPx ? `${sheetPx + 16}px` : "28px";
        for (const btn of [mapActions, locateBtn]) {
            btn.style.transition = "bottom .25s ease";
            btn.style.bottom = bottom;
            btn.style.visibility = stage === "full" ? "hidden" : "";
        }
    }

    // 상세 페이지·검색 결과·화면 안 목록 어디서든 즐겨찾기가 바뀌면 지도의 즐겨찾기 마커와 열려 있는 목록의 하트를 같이 맞춤
    function handleFavoriteToggled() {
        applyFavoriteMarkers();
        viewportList.refreshHearts();
    }

    const viewportList = initViewportList(map, {
        getMyLocation: () => myLatLng,
        onRowTap: focusFromList,
        onFavoriteToggled: handleFavoriteToggled,
        onSheetChange: shiftMapButtons,
    });

    // --- 상세페이지(하단 시트+히어로 페이지) 초기화 ---
    // 검색결과 페이지가 열려 있을 때 "지도에서 보기"를 누르면 그것도 같이 닫아야 해서, search 쪽 hideResultsPage를 아래서 연결(초기값은 빈 함수)
    let hideResultsPage = () => {};
    const detailPage = initDetailPage(map, {
        onFavoriteToggled: handleFavoriteToggled,
        onNavigateToMap: (poi) => {
            hideResultsPage();
            showPinOnMap(poi);
        },
    });

    // --- 검색(지역명+명소) 초기화 — 카테고리 칩과 같은 상단 바(top)에 검색창을 끼워넣음 ---
    const search = initSearch(map, top, {
        getAreaStats,
        getMyLocation: () => myLatLng,
        requestLocation,
        onFavoriteToggled: handleFavoriteToggled,
        detailPage,
    });
    hideResultsPage = search.hideResultsPage;

    // --- 뱃지(시/도 집계) — 전국 단위라 뷰포트와 무관해서 지도를 움직여도 재조회 안 함(처음 + 카테고리 칩을 바꿀 때만 조회) ---
    let regions = [];
    let adminMarkers = [];

    function rebuildAdminMarkers() {
        adminMarkers.forEach((m) => m.setMap(null));
        adminMarkers = regions.map((a) => {
            const position = new naver.maps.LatLng(a.lat, a.lng);
            const marker = new naver.maps.Marker({
                position,
                icon: { content: adminIconHtml(a) },
                map: null,
            });
            // 클릭 시 클러스터 단계로 줌인해서 하위 시군구를 보여줌
            naver.maps.Event.addListener(marker, "click", () => map.morph(position, ADMIN_MAX_ZOOM + 1));
            return marker;
        });
    }

    let regionsRequestId = 0;

    // 지도에 그릴 데이터(지역 집계·전국 좌표)를 못 받으면 빈 지도만 보여서 이유를 알 수 없음 — 둘 중 하나라도 실패하면 "다시 시도" 알림을 띄움.
    let regionsFailed = false;
    let itemsFailed = false;
    function updateLoadNotice() {
        if (!regionsFailed && !itemsFailed) {
            hideRetryNotice();
            return;
        }
        showRetryNotice("명소를 불러오지 못했어요", () => {
            fetchRegions();
            initTourismData();
        });
    }

    async function fetchRegions() {
        const requestId = ++regionsRequestId;
        let next = [];
        let failed = false;
        try {
            const query = categoryQuery();
            const res = await apiFetch(`/api/tourism/regions/summary${query ? `?${query}` : ""}`);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            next = await res.json();
        } catch (err) {
            console.error("지역별 관광정보 집계를 불러오지 못했어요:", err);
            failed = true;
        }
        if (requestId !== regionsRequestId) return; // 그새 칩을 또 눌렀으면 이 결과는 무시(레이스 방지)
        regionsFailed = failed;
        updateLoadNotice();
        regions = next;
        rebuildAdminMarkers();
        applyMode();
    }

    // --- 클러스터+핀 — 전국 좌표를 최초 1회(또는 버전이 바뀌었을 때만) 받아 로컬에서 처리 ---
    // 화면 밀도(픽셀 반경) 기준으로 묶어서 실제 좌표 근처에 마커가 찍힘 — 행정구역 중심 고정 좌표 방식과
    // 달리 강원도처럼 시군구가 넓은 지역에서도 핀이 실제로 어디 있는지 위치로 바로 보임.
    // 카테고리별로 Supercluster 인덱스를 하나씩 미리 만들어두고, idle(pan/zoom 끝)마다 현재 화면+줌
    // 기준으로 다시 계산함(로컬 계산, 네트워크 없음). 클러스터든 개별 핀이든 같은 결과 배열에 섞여서 나옴
    // (같은 줌에서 주변에 2개 이상 뭉쳐있으면 클러스터, 아니면 개별 핀) — 그래서 예전처럼 "클러스터 구간"과
    // "핀 구간"을 줌 값으로 나눌 필요가 없어짐.
    let cachedItems = [];

    // 검색 페이지용 — 시/도·시군구별 명소 수를 캐시된 전체 좌표에서 직접 셈(지도 클러스터링 방식과 무관).
    // 후보 행의 "강릉시 · 명소 183곳"과 "지역 바로가기"(시/도 → 시군구)가 씀. contentTypeId를 주면 그 카테고리만 셈.
    // 캐시가 바뀌면(처음 로드 등) 다시 계산하고, 같은 카테고리는 결과를 재사용함.
    let areaStatsSource = null;
    const areaStatsByType = new Map();
    function getAreaStats(contentTypeId = null) {
        if (areaStatsSource !== cachedItems) {
            areaStatsByType.clear();
            areaStatsSource = cachedItems;
        }
        const cacheKey = contentTypeId ?? "all";
        if (!areaStatsByType.has(cacheKey)) {
            const regionCounts = new Map();
            const districtCounts = new Map();
            cachedItems.forEach((item) => {
                if (contentTypeId !== null && item.contentTypeId !== contentTypeId) return;
                if (!item.regnCd) return;
                regionCounts.set(item.regnCd, (regionCounts.get(item.regnCd) || 0) + 1);
                if (!item.signguCd) return;
                const key = `${item.regnCd}-${item.signguCd}`;
                const entry = districtCounts.get(key);
                if (entry) {
                    entry.count += 1;
                    return;
                }
                const info = districtInfo(item.regnCd, item.signguCd);
                if (info) districtCounts.set(key, { regionCode: item.regnCd, districtCode: item.signguCd, districtName: info.name, count: 1 });
            });
            areaStatsByType.set(cacheKey, {
                regions: [...regionCounts].map(([regionCode, count]) => ({ regionCode, regionName: regionName(regionCode) || regionCode, count })),
                districts: [...districtCounts.values()],
            });
        }
        return areaStatsByType.get(cacheKey);
    }
    let clusterIndexes = null; // { all, tourist, culture, festival } → Supercluster 인스턴스
    let pointMarkers = new Map(); // key: "<카테고리>:c:<clusterId>" | "<카테고리>:p:<contentId>" — 카테고리 접두어 덕에 카테고리 전환 시 자동으로 싹 다시 그려짐

    // 핀 선택(탭하면 이름 라벨 표시, 바텀시트는 안 띄움) — 같은 핀을 한 번 더 탭하면 상세 페이지로 이동.
    // 선택된 핀은 다른 클러스터·핀에 안 가려지게 zIndex를 확 올려둠(선택 해제되면 원래 값으로 되돌림).
    let selectedContentId = null;
    let selectedMarker = null;
    let selectedItem = null; // 이름(title)까지 채워진 버전 — 라벨에 씀
    // 클러스터에 묶여 핀이 없는 명소를 목록에서 선택했을 때 그 자리에 임시로 띄운 핀 { key, p }. 개별 핀 구간이 되면 진짜 핀으로 이어받음.
    let ghost = null;

    function removeGhost() {
        if (!ghost) return;
        pointMarkers.get(ghost.key)?.setMap(null);
        pointMarkers.delete(ghost.key);
        ghost = null;
    }

    function deselectMarker() {
        if (!selectedMarker) return;
        selectedMarker.setIcon({ content: pinIconHtml(selectedItem, false, showingFavorites) });
        selectedMarker.setZIndex(DEFAULT_Z);
    }

    function clearSelection() {
        deselectMarker();
        selectedContentId = null;
        selectedMarker = null;
        selectedItem = null;
        removeGhost();
        viewportList.setSelected(null);
    }

    async function handlePinClick(p) {
        if (selectedContentId === p.contentId) {
            const detail = await fetchDetail(p.contentId);
            if (detail) detailPage.showDetailPage(detail);
            return;
        }
        selectPin(p);
    }

    // 핀을 선택 상태로 만듦(커진 진한 핀 + 이름 라벨). 핀 탭과 "지도에서 보기"로 들어온 경우 둘 다 씀.
    async function selectPin(p) {
        deselectMarker(); // 이전에 선택돼 있던 핀은 기본 모양·zIndex로 되돌림
        if (ghost && ghost.p.contentId !== p.contentId) removeGhost(); // 다른 걸 선택했으면 임시 핀은 치움

        selectedContentId = p.contentId;
        selectedItem = p;
        viewportList.setSelected(p.contentId);
        selectedMarker = pointMarkers.get(`${activeCat}:p:${p.contentId}`);
        selectedMarker?.setIcon({ content: pinIconHtml(p, true, showingFavorites) }); // 이름 조회 전 — 일단 커진 핀만 먼저 보여줌
        selectedMarker?.setZIndex(SELECTED_Z);

        const detail = await fetchDetail(p.contentId);
        if (selectedContentId !== p.contentId) return; // 응답 오는 사이 다른 핀을 선택했으면 이 결과는 무시(레이스 방지)
        selectedItem = detail ? { ...p, title: detail.title } : p;
        selectedMarker?.setIcon({ content: pinIconHtml(selectedItem, true, showingFavorites) });
    }

    function toFeature(item) {
        return { type: "Feature", properties: item, geometry: { type: "Point", coordinates: [item.mapX, item.mapY] } };
    }

    function buildClusterIndexes(items) {
        const byCat = { all: [], tourist: [], culture: [], festival: [] };
        items.forEach((item) => {
            byCat.all.push(item);
            const catKey = CONTENT_TYPE_TO_CAT[item.contentTypeId];
            if (catKey) byCat[catKey].push(item);
        });
        const indexes = {};
        for (const key of Object.keys(byCat)) {
            // radius: 화면 픽셀 기준(네이버 GL 타일 512 = supercluster 기본 extent라 1:1). 가장 큰 클러스터(72px)보다
            // 넉넉히 떨어지도록 100으로 잡음 — 실제 데이터로 폰 화면(390x700) 시뮬레이션해서 정함.
            // maxZoom: CLUSTER_MAX_ZOOM보다 큰 줌에서는 클러스터링을 아예 안 하고 원본 좌표를 그대로
            // 돌려주게 됨(supercluster 자체 동작) — 그 줌을 넘어가면 무조건 개별 핀만 보임.
            // minPoints: 반경 안에 이 개수 미만이면 클러스터 대신 개별 핀으로 보여줌(그 이상 모이면 클러스터).
            indexes[key] = new Supercluster({ radius: 100, maxZoom: CLUSTER_MAX_ZOOM, minPoints: 10 }).load(byCat[key].map(toFeature));
        }
        return indexes;
    }

    // 화면에 개별 핀 하나를 올림 — refreshPoints(클러스터에서 풀린 핀)와 목록 행 탭(클러스터에 묶인 핀을 임시로 띄움)이 같이 씀.
    function createPinMarker(p) {
        const selected = selectedContentId === p.contentId;
        const marker = new naver.maps.Marker({
            position: new naver.maps.LatLng(p.mapY, p.mapX),
            icon: { content: pinIconHtml(p, selected, showingFavorites) },
            map,
            zIndex: selected ? SELECTED_Z : DEFAULT_Z,
        });
        naver.maps.Event.addListener(marker, "click", () => handlePinClick(p));
        pointMarkers.set(`${activeCat}:p:${p.contentId}`, marker);
        if (selected) selectedMarker = marker; // 카테고리 전환 등으로 마커가 재생성된 경우 참조 갱신
        return marker;
    }

    // 화면에 보이는 클러스터+개별 핀을 다시 그림 — pan·zoom·카테고리 전환마다 호출(로컬 계산, 네트워크 없음).
    function refreshPoints() {
        if (!clusterIndexes) return;
        const index = clusterIndexes[activeCat];
        const bounds = map.getBounds();
        const sw = bounds.getSW();
        const ne = bounds.getNE();
        const zoom = Math.round(map.getZoom());
        const clusterCat = catStyle(activeCat);

        const results = index.getClusters([sw.x, sw.y, ne.x, ne.y], zoom);
        const nextKeys = new Set();

        results.forEach((f) => {
            const [lng, lat] = f.geometry.coordinates;
            if (f.properties.cluster) {
                const key = `${activeCat}:c:${f.properties.cluster_id}`;
                nextKeys.add(key);
                if (pointMarkers.has(key)) return; // 같은 줌·같은 클러스터는 위치·개수가 항상 동일 — 재사용
                const position = new naver.maps.LatLng(lat, lng);
                const marker = new naver.maps.Marker({ position, icon: { content: clusterIconHtml(f.properties.point_count, clusterCat, showingFavorites) }, map, zIndex: DEFAULT_Z });
                naver.maps.Event.addListener(marker, "click", () => {
                    map.morph(position, index.getClusterExpansionZoom(f.properties.cluster_id));
                });
                pointMarkers.set(key, marker);
            } else {
                const p = f.properties;
                const key = `${activeCat}:p:${p.contentId}`;
                nextKeys.add(key);
                if (ghost && key === ghost.key) ghost = null; // 임시 핀이 이제 진짜 핀 — 같은 마커를 그대로 이어씀
                if (pointMarkers.has(key)) return; // 위치는 안 바뀌니 재사용(선택 아이콘 갱신은 handlePinClick이 직접 함)
                createPinMarker(p);
            }
        });

        // 임시 핀은 아직 클러스터에 묶여 있어도, 같은 카테고리이고 화면 안이면 그대로 둠(지도를 살짝 옮겨도 선택이 안 풀리게).
        const ghostStays =
            ghost && ghost.key.startsWith(`${activeCat}:`) && ghost.p.mapX >= sw.x && ghost.p.mapX <= ne.x && ghost.p.mapY >= sw.y && ghost.p.mapY <= ne.y;
        for (const [key, marker] of pointMarkers) {
            if (!nextKeys.has(key)) {
                if (ghostStays && key === ghost.key) continue;
                marker.setMap(null);
                pointMarkers.delete(key);
                if (key === `${activeCat}:p:${selectedContentId}` || key === ghost?.key) clearSelection(); // 선택된 핀이 화면 밖으로 나가거나 다시 클러스터에 묶임
            }
        }

        // "지도에서 보기"로 넘어온 명소 — 이동이 끝나 핀 단계 줌이 되면 그 핀을 선택해줌(이동 중간 단계에선 클러스터에 묶여 있을 수 있어서 기다림).
        if (pendingSelectId !== null && zoom > CLUSTER_MAX_ZOOM) {
            const target = results.find((f) => !f.properties.cluster && f.properties.contentId === pendingSelectId);
            pendingSelectId = null;
            if (target) selectPin(target.properties);
        }
    }

    // 상세 페이지의 "지도에서 보기"로 들어올 때 호출 — 지도 이동(상세 쪽에서 이미 시작함) 후 그 명소의 핀이 선택된 상태가 되게 함.
    let pendingSelectId = null;
    function showPinOnMap(poi) {
        // 지금 카테고리 필터에 안 걸리는 명소면 핀이 안 그려지니 "전체"로 되돌림
        if (activeCat !== "all" && CONTENT_TYPE_TO_CAT[poi.contentTypeId] !== activeCat) {
            activeCat = "all";
            renderChips();
            fetchRegions();
        }
        pendingSelectId = poi.contentId;
        if (getMode() === "points") refreshPoints(); // 이미 그 자리·줌이라 idle이 안 올 수도 있어서 바로 한 번 시도
    }

    // 지금 화면 안(현재 카테고리) 명소. 클러스터로 안 묶인 원본 점이 그대로 나오도록 "묶는 줌의 한 단계 위"로 조회함 —
    // 지금 줌이 몇이든 같은 방식으로 "화면 안 전부"가 나옴(로컬 계산, 네트워크 없음).
    function getViewportItems() {
        const bounds = map.getBounds();
        const sw = bounds.getSW();
        const ne = bounds.getNE();
        return clusterIndexes[activeCat].getClusters([sw.x, sw.y, ne.x, ne.y], CLUSTER_MAX_ZOOM + 1).map((f) => f.properties);
    }

    // 알약·목록에 "지금 화면 안 명소"를 알려줌 — 시/도 뱃지 단계·즐겨찾기 보기·좌표 캐시 준비 전엔 null(그 기능을 쉼).
    function refreshViewportList() {
        if (!clusterIndexes || getMode() !== "points" || showingFavorites) viewportList.update(null);
        else viewportList.update(getViewportItems());
    }

    // 목록의 행을 탭했을 때 — 그 명소의 핀을 선택(커진 핀 + 이름 라벨)하고, 같은 행을 한 번 더 탭하면 상세 페이지(핀을 탭할 때와 같음).
    // 줌아웃 구간(클러스터)에선 그 명소가 묶여 있어 핀이 없으니, 제자리(클러스터 위)에 선택된 핀을 임시로 띄움.
    // 시트는 viewportList가 이미 미리보기로 내려둔 뒤라(행 탭 처리 순서), 그래도 핀이 시트 뒤에 있으면 그 핀이 시트 위로 보일 만큼만 지도를 올림.
    function focusFromList(p) {
        if (selectedContentId === p.contentId) {
            handlePinClick(p);
            return;
        }
        const key = `${activeCat}:p:${p.contentId}`;
        if (ghost && ghost.p.contentId !== p.contentId) removeGhost();
        if (!pointMarkers.has(key)) {
            createPinMarker(p);
            ghost = { key, p };
        }
        selectPin(p);
        keepPinAboveSheet(p);
    }

    function keepPinAboveSheet(p) {
        const bounds = map.getBounds();
        const sw = bounds.getSW();
        const ne = bounds.getNE();
        const height = window.innerHeight;
        const pinY = ((ne.y - p.mapY) / (ne.y - sw.y)) * height; // 화면 위쪽부터의 핀 끝 위치(px) — 이 줌에선 위도가 화면에 선형이라 봐도 충분
        const limit = height - viewportList.visiblePx() - 80; // 핀 위에 이름 라벨이 붙으니 시트 윗선에서 80px은 띄움
        if (pinY <= limit) return;
        const center = map.getCenter();
        const latPerPx = (ne.y - sw.y) / height;
        map.panTo(new naver.maps.LatLng(center.y - (pinY - limit) * latPerPx, center.x)); // 중심을 남쪽으로 → 화면의 내용은 위로 올라감
    }

    async function initTourismData() {
        try {
            cachedItems = await loadTourismItems();
            itemsFailed = false;
        } catch (err) {
            console.error("전국 관광정보 좌표를 불러오지 못했어요:", err);
            cachedItems = [];
            itemsFailed = true;
        }
        updateLoadNotice();
        clusterIndexes = buildClusterIndexes(cachedItems);
        if (getMode() === "points") refreshPoints();
        refreshViewportList();
    }

    // 뱃지(admin) / 클러스터+핀(points) 중 하나만 보임 — 섞이지 않음.
    function getMode() {
        return map.getZoom() <= ADMIN_MAX_ZOOM ? "admin" : "points";
    }

    let lastMode = null;

    function applyMode() {
        const mode = getMode();
        adminMarkers.forEach((m) => m.setMap(mode === "admin" ? map : null));
        if (mode === "points") {
            refreshPoints();
        } else {
            pointMarkers.forEach((m) => m.setMap(null));
            pointMarkers.clear();
            clearSelection();
        }
        if (mode !== "points") detailPage.hideSheet();
        lastMode = mode;
        refreshViewportList();
    }

    // zoom_changed는 줌 제스처 중 여러 번(연속으로) 발생할 수 있어서, 매번 무조건 적용하면
    // admin↔points 경계를 안 넘었는데도 매 틱마다 불필요한 처리를 하게 됨 — 경계를 실제로
    // 넘었을 때만 적용(points 모드 안에서의 재계산은 아래 idle에서 따로 처리).
    function applyModeIfChanged() {
        if (getMode() === lastMode) return;
        applyMode();
    }

    // 선택된 핀 자신(또는 그 위 이름 라벨)을 탭한 게 아니면 무조건 선택 해제 — 지도 배경, 다른 핀·클러스터,
    // 시/도 뱃지, 검색창·칩·버튼 등 화면의 다른 모든 걸 눌렀을 때 전부 여기 해당됨.
    // 버블링 단계라 마커 자체의 click 리스너(핀 클릭 → 선택/상세이동)가 항상 먼저 실행된 뒤에 실행됨.
    // 단, 상세 페이지 안에서 누른 건 지도를 누른 게 아니므로 제외 — 상세에 들어갔다가 뒤로 와도 핀 선택이 유지돼야 함.
    document.addEventListener("click", (e) => {
        if (selectedContentId === null) return;
        if (e.target.closest?.(`[data-content-id="${selectedContentId}"]`)) return;
        if (e.target.closest?.(".ui-detail")) return;
        clearSelection();
    });

    naver.maps.Event.addListener(map, "zoom_changed", applyModeIfChanged);
    // 지도가 멈췄을 때(idle) 클러스터+핀을 화면·줌 기준으로 다시 계산 — 드래그 중엔 재계산 안 함.
    // 뱃지는 전국 단위라 무관해서 여기서 손 안 댐.
    naver.maps.Event.addListener(map, "idle", () => {
        if (getMode() === "points") refreshPoints();
        refreshViewportList();
    });

    // 지도의 빈 곳(핀이 아닌 곳)을 탭하면 열려 있는 "이 화면 명소" 목록을 닫음. 지도를 끌어서 움직이는 건 탭이 아니라서
    // 목록은 그대로 있고 "이 지역으로 새로고침" 칩만 뜸.
    document.getElementById("map").addEventListener("click", (e) => {
        if (!e.target.closest("[data-content-id]")) viewportList.close();
    });
    fetchRegions(); // 뱃지는 전국 단위라 뷰포트와 무관 — 지도 이동엔 재조회 안 함(카테고리 칩을 바꿀 때만 다시 조회)
    initTourismData(); // 전국 좌표 캐시 로드 — 완료되면 클러스터 인덱스를 만들고 그 시점 줌에 맞게 그려짐
    applyMode();

    // 코스 설정 페이지는 맨 마지막에 초기화 — uiRoot에 다른 페이지들보다 나중에 붙어야 DOM상 그 위에 그려짐(안 그러면 검색바 등에 가려짐)
    const coursePlanner = initCoursePlanner();
    mapActions.querySelector(".ui-course-btn").addEventListener("click", () => coursePlanner.open());
}
