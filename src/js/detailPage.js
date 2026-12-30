// 상세페이지 — 핀/검색 결과 클릭 시 미리보기(하단 시트)와 전체 상세(히어로 이미지형) 두 단계를 담당.
import { el } from "./dom.js";
import { attachBannerToPage } from "./bannerAd.js";
import { registerBackLayer } from "./backNav.js";
import { track } from "./track.js";
import { CATS, CONTENT_TYPE_TO_CAT, THUMB_PLACEHOLDER } from "./categories.js";
import { isFavorite, toggleFavorite } from "./favoritesStore.js";
import { apiFetch } from "./userApi.js";
import { CLUSTER_MAX_ZOOM } from "./zoomLevels.js";

// 상세 페이지의 홈페이지 링크 영역을 만듦.
// 관광공사 원본 데이터가 지저분해서(여러 링크가 구분자 없이 붙어있는 경우 등) 값 전체가 URL 하나로만 보일 때만 클릭 가능한 링크로 만들고,
// 아니면 잘못된 링크를 만드는 대신 텍스트 그대로만 보여줌
function homepageLinkHtml(homepage) {
    if (!homepage) return "";
    const trimmed = homepage.trim();
    const looksLikeSingleUrl = /^\S+$/.test(trimmed) && /\.[a-z]{2,}(\/\S*)?$/i.test(trimmed);
    if (!looksLikeSingleUrl) {
        return `<div style="font:500 12px system-ui;color:rgba(0,0,0,.5);margin-top:14px;word-break:break-all">${trimmed}</div>`;
    }
    const href = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return `<a href="${href}" target="_blank" rel="noopener" style="display:inline-block;margin-top:14px;font:600 12px system-ui;color:#3d7fe0;text-decoration:none">홈페이지 바로가기 ↗</a>`;
}

// zoomUI.js도 씀(핀 선택 시 이름 라벨을 채우거나, 라벨을 한 번 더 탭해서 상세 페이지로 바로 넘어갈 때).
export async function fetchDetail(contentId) {
    try {
        const res = await apiFetch(`/api/tourism/${contentId}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
    } catch (err) {
        console.error("상세 정보를 불러오지 못했어요:", err);
        return null;
    }
}

// onFavoriteToggled: 하트 버튼으로 즐겨찾기 상태가 바뀌었을 때 호출(지도의 즐겨찾기 마커를 다시 그리는 용도)
// onNavigateToMap(poi): "지도에서 보기"로 지도로 돌아갈 때 호출(검색결과 페이지를 같이 닫고, 그 명소 핀을 선택 상태로 만드는 용도)
export function initDetailPage(map, { onFavoriteToggled, onNavigateToMap } = {}) {
    const uiRoot = document.getElementById("ui-root");

    // --- 하단 상세 시트 ---
    const sheet = el(`
        <div class="ui-sheet" style="position:fixed;left:0;right:0;bottom:0;background:#fff;border-radius:20px 20px 0 0;padding:14px 16px calc(14px + env(safe-area-inset-bottom));box-shadow:0 -4px 16px rgba(0,0,0,.15);display:none;gap:10px;cursor:pointer">
            <div class="ui-sheet-thumb" style="width:56px;height:56px;border-radius:12px;background:${THUMB_PLACEHOLDER};background-size:cover;background-position:center;flex:none"></div>
            <div style="display:flex;flex-direction:column;gap:4px;min-width:0;flex:1">
                <div style="display:flex;align-items:center;gap:6px">
                    <span class="ui-sheet-title" style="font:700 14px system-ui;color:#1a1a1a"></span>
                    <span class="ui-sheet-tag" style="font:600 10px system-ui;padding:2px 6px;border-radius:6px"></span>
                </div>
                <div class="ui-sheet-desc" style="font:12px system-ui;color:rgba(0,0,0,.45);display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden"></div>
            </div>
            <div class="ui-sheet-close" style="font:600 18px system-ui;color:rgba(0,0,0,.3);cursor:pointer;padding:4px">×</div>
        </div>
    `);
    uiRoot.appendChild(sheet);
    sheet.querySelector(".ui-sheet-close").addEventListener("click", (e) => {
        e.stopPropagation(); // 상세 페이지로 이동하는 시트 자체의 클릭 핸들러로 안 번지게 막음
        hideSheet();
    });
    // 닫기 버튼 이외 영역을 탭하면 상세 페이지(히어로 이미지형)로 이동
    sheet.addEventListener("click", () => {
        if (!currentSheetItem) return;
        showDetailPage(currentSheetItem);
    });

    let currentSheetItem = null;
    let sheetRequestId = 0;

    function showSheet(poi) {
        const requestId = ++sheetRequestId;
        const cat = CATS[CONTENT_TYPE_TO_CAT[poi.contentTypeId]];

        currentSheetItem = poi;
        sheet.style.display = "flex";
        // title·firstImage는 poi에 없을 수 있음(지도 클러스터링용 캐시는 id+타입+좌표만 들고 있어서) —
        // 있으면 바로 보여주고, 없으면 상세 조회 완료 때 같이 채움.
        sheet.querySelector(".ui-sheet-title").textContent = poi.title || "불러오는 중…";
        const tag = sheet.querySelector(".ui-sheet-tag");
        tag.textContent = cat.label;
        tag.style.color = cat.color;
        tag.style.background = cat.color + "1f";
        sheet.querySelector(".ui-sheet-desc").textContent = "불러오는 중…";
        sheet.querySelector(".ui-sheet-thumb").style.backgroundImage = poi.firstImage ? `url(${poi.firstImage})` : THUMB_PLACEHOLDER;

        // overview는 /nearby 응답엔 항상 없고 상세 조회(on-demand)로만 채워짐 —
        // 이 응답이 title·firstImage·addr1·mapX/Y까지 전부 들고 있어서, poi가 부실했어도 여기서 완전한 값으로 교체함
        // (시트를 탭해서 상세 페이지로 넘어갈 때 currentSheetItem이 온전해야 하기 때문).
        fetchDetail(poi.contentId).then((detail) => {
            if (requestId !== sheetRequestId) return; // 그새 다른 핀을 클릭했으면 무시
            if (detail) {
                currentSheetItem = detail;
                sheet.querySelector(".ui-sheet-title").textContent = detail.title;
                sheet.querySelector(".ui-sheet-thumb").style.backgroundImage = detail.firstImage ? `url(${detail.firstImage})` : THUMB_PLACEHOLDER;
            }
            sheet.querySelector(".ui-sheet-desc").textContent = detail?.overview || "설명이 없어요.";
        });
    }
    function hideSheet() {
        sheet.style.display = "none";
    }

    // --- 상세 페이지(히어로 이미지형) — 검색결과 항목 탭 시 진입, 지도로 나가는 진입점 ---
    // 검색결과 페이지(.ui-results) 위에 겹쳐 떠야(← 누르면 그 목록으로 돌아옴) 하는데, 그쪽이 DOM상 나중에 붙어서
    // 기본으론 그 위에 그려지고 상세가 뒤에 깔려버림 — z-index로 끌어올림.
    const detailPage = el(`
        <div class="ui-detail" style="position:fixed;inset:0;z-index:1;background:#fff;display:none;flex-direction:column">
            <div class="ui-detail-scroll" style="flex:1;overflow-y:auto">
                <div style="position:relative">
                    <div class="ui-detail-thumb" style="width:100%;height:220px;background:${THUMB_PLACEHOLDER};background-size:cover;background-position:center"></div>
                    <div class="ui-detail-fav" style="position:absolute;top:14px;right:14px;width:32px;height:32px;border-radius:50%;background:rgba(255,255,255,.9);display:flex;align-items:center;justify-content:center;cursor:pointer;font:600 18px system-ui;color:#e8735c">♡</div>
                </div>
                <div class="ui-detail-gallery" style="display:none;gap:6px;overflow-x:auto;padding:10px 16px 0"></div>
                <div style="padding:16px 16px 8px">
                    <div style="display:flex;align-items:center;gap:6px;margin-bottom:4px">
                        <span class="ui-detail-title" style="font:700 17px system-ui;color:#1a1a1a"></span>
                        <span class="ui-detail-tag" style="font:600 11px system-ui;padding:1px 6px;border-radius:6px;flex:none"></span>
                    </div>
                    <div class="ui-detail-addr" style="font:500 12px system-ui;color:rgba(0,0,0,.45)"></div>
                    <div class="ui-detail-period" style="display:none;align-items:center;gap:5px;margin-top:8px;font:600 12px system-ui;color:#1a1a1a"></div>
                </div>
                <div style="height:1px;background:rgba(0,0,0,.06);margin:10px 16px"></div>
                <div class="ui-detail-info-section" style="display:none;padding:0 16px 8px">
                    <div style="font:700 13px system-ui;color:#1a1a1a;margin-bottom:8px">이용 안내</div>
                    <div class="ui-detail-info" style="display:flex;flex-direction:column;gap:10px"></div>
                </div>
                <div style="padding:8px 16px 16px">
                    <div style="font:700 13px system-ui;color:#1a1a1a;margin-bottom:6px">소개</div>
                    <div class="ui-detail-desc" style="font:500 13px system-ui;color:rgba(0,0,0,.65);line-height:1.6;white-space:pre-line"></div>
                    <div class="ui-detail-homepage"></div>
                </div>
            </div>
            <div style="display:flex;gap:8px;padding:12px 14px calc(12px + env(safe-area-inset-bottom));border-top:1px solid rgba(0,0,0,.06)">
                <a class="ui-detail-tel-btn" style="display:none;box-sizing:border-box;flex:none;background:#fff;color:#1a1a1a;border:1.5px solid #1a1a1a;border-radius:14px;padding:12px 18px;font:700 14px system-ui;text-align:center;text-decoration:none;cursor:pointer">전화</a>
                <div class="ui-detail-map-btn" style="box-sizing:border-box;flex:1;background:#1a1a1a;color:#fff;border-radius:14px;padding:13px;font:700 14px system-ui;text-align:center;cursor:pointer">지도에서 보기</div>
            </div>
        </div>
    `);
    uiRoot.appendChild(detailPage);
    // 배너 광고 — 맨 아래 버튼 줄(전화·지도에서 보기) 위, 본문(스크롤 영역) 맨 끝에. 상세가 보일 때만 뜸
    attachBannerToPage(detailPage, { bodyEl: detailPage.querySelector(".ui-detail-scroll") });

    let currentDetailItem = null;
    let detailRequestId = 0;

    function showDetailPage(poi) {
        const requestId = ++detailRequestId;
        const cat = CATS[CONTENT_TYPE_TO_CAT[poi.contentTypeId]];

        track("detail_view", { content_id: poi.contentId, content_type: poi.contentTypeId }); // 전환 지표(대표) — 상세 페이지로 이동했을 때
        hideSheet(); // 시트가 detailPage보다 DOM상 나중에 붙어 있어서(=위에 그려짐) 하단 CTA를 가리는 걸 막음
        currentDetailItem = poi;
        renderFavButton(false); // 즐겨찾기 여부를 서버에서 받아오기 전까지 잠깐 빈 하트로 표시
        isFavorite(poi.contentId).then((fav) => {
            if (requestId !== detailRequestId) return; // 그새 다른 항목을 열었으면 무시(레이스 방지)
            renderFavButton(fav);
        });
        detailPage.querySelector(".ui-detail-title").textContent = poi.title;
        const tag = detailPage.querySelector(".ui-detail-tag");
        tag.textContent = cat.label;
        tag.style.color = cat.color;
        tag.style.background = cat.color + "1f";
        detailPage.querySelector(".ui-detail-addr").textContent = poi.addr1;

        const periodEl = detailPage.querySelector(".ui-detail-period");
        if (poi.contentTypeId === CATS.festival.contentTypeId && poi.eventStartDate && poi.eventEndDate) {
            periodEl.textContent = `${poi.eventStartDate.replaceAll("-", ".")} ~ ${poi.eventEndDate.replaceAll("-", ".")}`;
            periodEl.style.display = "flex";
        } else {
            periodEl.style.display = "none";
        }

        detailPage.querySelector(".ui-detail-desc").textContent = "불러오는 중…";
        detailPage.querySelector(".ui-detail-homepage").innerHTML = "";
        renderExtras({ firstImage: poi.firstImage }); // 이전 항목의 갤러리·이용 안내·전화 버튼이 남아 있지 않게 초기화
        detailPage.querySelector(".ui-detail-scroll").scrollTop = 0;
        detailPage.style.display = "flex";

        function applyDetail(detail) {
            if (requestId !== detailRequestId) return; // 그새 다른 항목을 열었으면 이 결과는 무시(레이스 방지)
            detailPage.querySelector(".ui-detail-desc").textContent = detail?.overview || "설명이 없어요.";
            detailPage.querySelector(".ui-detail-homepage").innerHTML = homepageLinkHtml(detail?.homepage);
            if (detail) renderExtras(detail);
        }
        // 지도 시트에서 넘어온 항목은 이미 상세 조회를 마쳐서(infoItems가 배열) 다시 안 불러도 됨.
        // overview·homepage·이용 안내·사진은 /search 응답엔 없고 상세 조회(on-demand)로만 채워짐.
        if (Array.isArray(poi.infoItems)) applyDetail(poi);
        else fetchDetail(poi.contentId).then(applyDetail);
    }

    // 전화번호 문자열("031-8078-8076~7", "0507-1335-8749 (사전 예약 필수)")에서 걸 수 있는 첫 번호만 뽑음.
    function dialableNumber(tel) {
        const match = tel?.match(/(?:\d{2,4}-)?\d{3,4}-\d{4}/);
        return match ? match[0] : null;
    }

    function infoRowEl(label, value) {
        const row = document.createElement("div");
        row.style.cssText = "display:flex;gap:12px";
        const labelEl = document.createElement("div");
        labelEl.style.cssText = "flex:none;width:72px;font:600 12px system-ui;color:rgba(0,0,0,.4);padding-top:1px";
        labelEl.textContent = label;
        const valueEl = document.createElement("div");
        valueEl.style.cssText = "flex:1;min-width:0;font:500 13px system-ui;color:rgba(0,0,0,.75);line-height:1.5;white-space:pre-line;word-break:break-word";
        valueEl.textContent = value;
        row.append(labelEl, valueEl);
        return row;
    }

    // 사진(히어로+썸네일 스트립)·이용 안내·전화 버튼 — 외부 API 텍스트라 전부 textContent로만 넣음.
    function renderExtras({ firstImage, images = [], infoItems = [], tel = null }) {
        const hero = detailPage.querySelector(".ui-detail-thumb");
        const gallery = detailPage.querySelector(".ui-detail-gallery");
        const photos = [...new Set([firstImage, ...images].filter(Boolean))];
        hero.style.backgroundImage = photos.length ? `url(${photos[0]})` : THUMB_PLACEHOLDER;
        gallery.innerHTML = "";
        photos.forEach((url, i) => {
            const thumb = document.createElement("div");
            thumb.style.cssText = `flex:none;width:64px;height:64px;border-radius:10px;background:#e2e6de url(${url}) center/cover;cursor:pointer;border:2px solid ${i === 0 ? "#1a1a1a" : "transparent"}`;
            thumb.addEventListener("click", () => {
                hero.style.backgroundImage = `url(${url})`;
                [...gallery.children].forEach((c) => (c.style.borderColor = c === thumb ? "#1a1a1a" : "transparent"));
            });
            gallery.appendChild(thumb);
        });
        gallery.style.display = photos.length > 1 ? "flex" : "none";

        const dialable = dialableNumber(tel);
        const rows = infoItems.map((i) => infoRowEl(i.label, i.value));
        // 걸 수 있는 번호가 안 뽑히면(예: "문의처 별도") 버튼 대신 안내 행으로 그대로 보여줌
        if (tel && !dialable) rows.unshift(infoRowEl("문의", tel));
        const infoEl = detailPage.querySelector(".ui-detail-info");
        infoEl.replaceChildren(...rows);
        detailPage.querySelector(".ui-detail-info-section").style.display = rows.length ? "block" : "none";

        const telBtn = detailPage.querySelector(".ui-detail-tel-btn");
        telBtn.style.display = dialable ? "block" : "none";
        if (dialable) telBtn.href = `tel:${dialable.replaceAll("-", "")}`;
    }

    function hideDetailPage() {
        detailPage.style.display = "none";
    }

    function renderFavButton(fav) {
        const btn = detailPage.querySelector(".ui-detail-fav");
        btn.textContent = fav ? "♥" : "♡";
        btn.style.background = fav ? "#e8735c" : "rgba(255,255,255,.9)";
        btn.style.color = fav ? "#fff" : "#e8735c";
    }

    registerBackLayer({ priority: 50, isOpen: () => detailPage.style.display === "flex", close: hideDetailPage }); // 내비게이션 바 뒤로가기
    detailPage.querySelector(".ui-detail-fav").addEventListener("click", async () => {
        if (!currentDetailItem) return;
        const nowFav = await toggleFavorite(currentDetailItem);
        renderFavButton(nowFav);
        onFavoriteToggled?.(); // 지도에 즐겨찾기 표시 중이면 방금 토글한 게 바로 반영되게
    });
    detailPage.querySelector(".ui-detail-map-btn").addEventListener("click", () => {
        if (!currentDetailItem) return;
        map.morph(new naver.maps.LatLng(currentDetailItem.mapY, currentDetailItem.mapX), CLUSTER_MAX_ZOOM + 1);
        hideDetailPage();
        onNavigateToMap?.(currentDetailItem);
    });

    return { showSheet, hideSheet, showDetailPage, hideDetailPage };
}
