// 코스 설정 페이지 — "내 코스" 목록 + 편집(타임라인형) 화면.
// 백엔드 API(/api/users/courses) 연동. 새 코스는 "저장" 누르기 전까진 로컬 상태로만 존재하고
// 첫 저장 때만 POST가 나감(핸드오프 문서 "새 코스 생성 시점" B안 참고) — 그래야 저장 안 하고 나가도 서버에 빈 코스가 안 남음.

import { getFavorites } from "./favoritesStore.js";
import { attachBannerToPage } from "./bannerAd.js";
import { registerBackLayer } from "./backNav.js";
import { CATS, CONTENT_TYPE_TO_CAT, THUMB_PLACEHOLDER } from "./categories.js";
import { apiFetch } from "./userApi.js";
import { track } from "./track.js";
import { showToast } from "./toast.js";

function el(html) {
    const t = document.createElement("template");
    t.innerHTML = html.trim();
    return t.content.firstChild;
}

function escapeAttr(str) {
    return String(str).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// --- 코스 API ---
async function fetchCourseList() {
    try {
        const res = await apiFetch("/api/users/courses");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
    } catch (err) {
        console.error("코스 목록을 불러오지 못했어요:", err);
        return null; // 빈 목록(길이 0)과 "불러오기 실패"를 구분하기 위해 null을 씀
    }
}

async function fetchCourseDetail(courseId) {
    try {
        const res = await apiFetch(`/api/users/courses/${courseId}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
    } catch (err) {
        console.error("코스 상세를 불러오지 못했어요:", err);
        return null;
    }
}

function toPayload(course) {
    return {
        title: course.title,
        segments: course.segments.map((s) => ({
            label: s.label,
            items: s.items.map((it) => ({ contentId: it.contentId, memo: it.memo || "" })),
        })),
    };
}

async function createCourseApi(course) {
    const res = await apiFetch("/api/users/courses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toPayload(course)),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

async function replaceCourseApi(courseId, course) {
    const res = await apiFetch(`/api/users/courses/${courseId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(toPayload(course)),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

async function deleteCourseApi(courseId) {
    const res = await apiFetch(`/api/users/courses/${courseId}`, { method: "DELETE" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

export function initCoursePlanner() {
    const uiRoot = document.getElementById("ui-root");
    const mapEl = document.getElementById("map");

    // --- 목록 페이지 ---
    const listPage = el(`
        <div class="ui-course-list" style="position:fixed;inset:0;background:#fff;display:none;flex-direction:column">
            <div style="padding:14px 16px 10px;display:flex;align-items:center;justify-content:space-between">
                <div style="display:flex;align-items:center;gap:8px">
                    <span style="font:700 17px system-ui;color:#1a1a1a">내 코스</span>
                </div>
                <div class="ui-course-new-btn" style="font:700 12px system-ui;color:#3d7fe0;cursor:pointer">+ 새 코스</div>
            </div>
            <div class="ui-course-list-body" style="flex:1;overflow-y:auto;padding:0 16px 16px"></div>
        </div>
    `);
    uiRoot.appendChild(listPage);
    attachBannerToPage(listPage); // 맨 아래 배너 광고 — "내 코스" 목록 화면에만(편집 화면 등 다른 코스 화면에는 안 둠)

    // --- 편집 페이지 ---
    const editPage = el(`
        <div class="ui-course-edit" style="position:fixed;inset:0;background:#fff;display:none;flex-direction:column">
            <div class="ui-course-edit-scroll" style="flex:1;overflow-y:auto">
                <div style="padding:14px 16px 6px;display:flex;align-items:center;gap:8px">
                    <input class="ui-course-edit-title" placeholder="코스 이름" style="flex:1;min-width:0;border:none;outline:none;font:700 15px system-ui;color:#1a1a1a;background:transparent">
                    <div class="ui-course-edit-delete" style="font:600 11px system-ui;color:rgba(0,0,0,.35);cursor:pointer;flex:none">삭제</div>
                </div>
                <div class="ui-course-timeline"></div>
            </div>
            <div class="ui-course-tray"></div>
            <div style="padding:12px 14px calc(12px + env(safe-area-inset-bottom));border-top:1px solid rgba(0,0,0,.06)">
                <div class="ui-course-save-btn" style="background:#1a1a1a;color:#fff;text-align:center;border-radius:14px;padding:13px;font:700 14px system-ui;cursor:pointer">저장</div>
            </div>
        </div>
    `);
    uiRoot.appendChild(editPage);

    // --- 확인/알림 다이얼로그(삭제 확인·저장 여부 확인·에러 알림 공용) ---
    const confirmOverlay = el(`
        <div class="ui-course-confirm-overlay" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,.4);align-items:center;justify-content:center;z-index:1">
            <div class="ui-course-confirm-box" style="background:#fff;border-radius:16px;padding:20px;width:calc(100% - 64px);max-width:300px"></div>
        </div>
    `);
    uiRoot.appendChild(confirmOverlay);

    confirmOverlay.addEventListener("click", (e) => {
        if (e.target === confirmOverlay) confirmOverlay.style.display = "none"; // 배경 탭 = 그냥 닫기, 아무 동작 안 함
    });

    function showConfirm({ title, message, confirmText, onConfirm, cancelText, onCancelButton }) {
        const box = confirmOverlay.querySelector(".ui-course-confirm-box");
        box.innerHTML = `
            <div style="font:700 15px system-ui;color:#1a1a1a;margin-bottom:${message ? "6px" : "16px"}">${title}</div>
            ${message ? `<div style="font:500 13px system-ui;color:rgba(0,0,0,.55);margin-bottom:18px;line-height:1.5">${message}</div>` : ""}
            <div style="display:flex;gap:8px">
                <div class="confirm-cancel-btn" style="flex:1;text-align:center;padding:11px;border-radius:12px;background:#f3f4f0;font:700 13px system-ui;color:#1a1a1a;cursor:pointer">${cancelText}</div>
                <div class="confirm-ok-btn" style="flex:1;text-align:center;padding:11px;border-radius:12px;background:#e8735c;font:700 13px system-ui;color:#fff;cursor:pointer">${confirmText}</div>
            </div>
        `;
        confirmOverlay.style.display = "flex";
        box.querySelector(".confirm-cancel-btn").addEventListener("click", () => {
            confirmOverlay.style.display = "none";
            if (onCancelButton) onCancelButton();
        });
        box.querySelector(".confirm-ok-btn").addEventListener("click", () => {
            confirmOverlay.style.display = "none";
            onConfirm();
        });
    }

    function showAlert({ title, message }) {
        const box = confirmOverlay.querySelector(".ui-course-confirm-box");
        box.innerHTML = `
            <div style="font:700 15px system-ui;color:#1a1a1a;margin-bottom:${message ? "6px" : "16px"}">${title}</div>
            ${message ? `<div style="font:500 13px system-ui;color:rgba(0,0,0,.55);margin-bottom:18px;line-height:1.5">${message}</div>` : ""}
            <div class="alert-ok-btn" style="text-align:center;padding:11px;border-radius:12px;background:#1a1a1a;font:700 13px system-ui;color:#fff;cursor:pointer">확인</div>
        `;
        confirmOverlay.style.display = "flex";
        box.querySelector(".alert-ok-btn").addEventListener("click", () => {
            confirmOverlay.style.display = "none";
        });
    }

    // --- 상태 ---
    let courseSummaries = []; // GET /courses 응답 그대로: [{courseId, title, createdAt, updatedAt, segmentCount, itemCount}]
    let currentCourse = null; // 편집 중인 코스: { id: number|null, title, segments: [{label, items:[{...tourismItem, memo}]}] }
    let isNewCourse = false;
    let hasUnsavedChanges = false;
    let isSaving = false;
    let activeSegIndex = 0;
    let editingSegIndex = null; // 즉시추가 후 편집형 - 방금 추가한 세그먼트의 라벨을 편집 중인 인덱스
    let editingMemoKey = null; // `${segIndex}-${itemIndex}` - 메모를 편집 중인 아이템

    function markDirty() {
        hasUnsavedChanges = true;
    }

    // --- 목록 화면 ---
    async function renderList() {
        const body = listPage.querySelector(".ui-course-list-body");
        body.innerHTML = `<div style="padding:40px 0;text-align:center;font:500 12px system-ui;color:rgba(0,0,0,.4)">불러오는 중…</div>`;

        const list = await fetchCourseList();
        if (list === null) {
            body.innerHTML = `<div style="padding:40px 0;text-align:center;font:500 12px system-ui;color:rgba(0,0,0,.4)">코스 목록을 불러오지 못했어요.</div>`;
            return;
        }
        courseSummaries = list;

        if (courseSummaries.length === 0) {
            body.innerHTML = `<div style="padding:60px 0;text-align:center">
                <div style="font:600 13px system-ui;color:rgba(0,0,0,.4);margin-bottom:14px">아직 만든 코스가 없어요</div>
                <div class="ui-course-empty-new" style="display:inline-block;background:#1a1a1a;color:#fff;border-radius:12px;padding:11px 20px;font:700 13px system-ui;cursor:pointer">+ 새 코스 만들기</div>
            </div>`;
            body.querySelector(".ui-course-empty-new").addEventListener("click", startNewCourse);
            return;
        }

        body.innerHTML = courseSummaries
            .map(
                (c, i) => `<div class="ui-course-card" data-i="${i}" style="background:#fff;border:1px solid rgba(0,0,0,.08);border-radius:14px;padding:14px;margin-bottom:10px;cursor:pointer">
                    <div style="font:700 14px system-ui;color:#1a1a1a">${c.title || "제목 없는 코스"}</div>
                    <div style="font:500 11px system-ui;color:rgba(0,0,0,.42);margin-top:3px">세그먼트 ${c.segmentCount}개 · 장소 ${c.itemCount}곳</div>
                </div>`
            )
            .join("");
        body.querySelectorAll(".ui-course-card").forEach((card) => {
            card.addEventListener("click", () => openExistingCourse(Number(card.dataset.i)));
        });
    }

    function startNewCourse() {
        currentCourse = { id: null, title: "", segments: [] };
        isNewCourse = true;
        hasUnsavedChanges = false;
        activeSegIndex = 0;
        editingSegIndex = null;
        editingMemoKey = null;
        listPage.style.display = "none";
        openEdit();
    }

    async function openExistingCourse(index) {
        const summary = courseSummaries[index];

        listPage.style.display = "none";
        editPage.style.display = "flex";
        editPage.querySelector(".ui-course-edit-title").value = summary.title || "";
        editPage.querySelector(".ui-course-timeline").innerHTML = `<div style="padding:20px 16px;font:500 12px system-ui;color:rgba(0,0,0,.4)">불러오는 중…</div>`;
        editPage.querySelector(".ui-course-tray").innerHTML = "";

        const detail = await fetchCourseDetail(summary.courseId);
        if (!detail) {
            editPage.style.display = "none";
            listPage.style.display = "flex";
            showAlert({ title: "코스를 불러오지 못했어요", message: "네트워크 상태를 확인하고 다시 시도해주세요." });
            return;
        }

        currentCourse = {
            id: detail.courseId,
            title: detail.title,
            segments: detail.segments.map((s) => ({
                label: s.label,
                items: s.items.map((it) => ({ ...it, memo: it.memo || "" })),
            })),
        };
        isNewCourse = false;
        hasUnsavedChanges = false;
        activeSegIndex = 0;
        editingSegIndex = null;
        editingMemoKey = null;

        editPage.querySelector(".ui-course-edit-title").value = currentCourse.title;
        renderTimeline();
        renderTray();
        editPage.querySelector(".ui-course-edit-scroll").scrollTop = 0;
    }

    // --- 편집 화면 ---
    function openEdit() {
        editPage.querySelector(".ui-course-edit-title").value = currentCourse.title;
        renderTimeline();
        renderTray();
        editPage.querySelector(".ui-course-edit-scroll").scrollTop = 0;
        editPage.style.display = "flex";
    }

    function closeEditToList() {
        editPage.style.display = "none";
        renderList();
        listPage.style.display = "flex";
    }

    function timelineHtml() {
        const segs = currentCourse.segments;
        const addSegBtnHtml = `<div class="ui-add-seg-btn" style="border:1px dashed rgba(0,0,0,.22);border-radius:12px;padding:12px;text-align:center;font:700 12px system-ui;color:rgba(0,0,0,.42);cursor:pointer;margin-top:6px">+ 세그먼트 추가</div>`;

        if (segs.length === 0) {
            return `<div style="padding:20px 16px 0;font:500 12px system-ui;color:rgba(0,0,0,.4)">세그먼트가 없어요. 아래에서 추가해보세요.</div>
                <div style="padding:12px 16px 16px">${addSegBtnHtml}</div>`;
        }

        let counter = 0;
        let html = '<div style="position:relative;padding:6px 16px 4px 24px">';
        html += '<div style="position:absolute;left:32px;top:14px;bottom:14px;width:2px;background:rgba(0,0,0,.1)"></div>';
        segs.forEach((seg, si) => {
            const isActive = si === activeSegIndex;
            const isEditingLabel = si === editingSegIndex;
            html += `<div class="ui-seg-header" data-seg="${si}" style="display:flex;align-items:center;gap:8px;margin:${si === 0 ? 0 : 16}px 0 10px;position:relative;cursor:pointer">
                <div style="width:14px;height:14px;border-radius:50%;background:${isActive ? "#3d7fe0" : "#1a1a1a"};flex:none;position:relative;z-index:1;margin-left:6px"></div>
                ${
                    isEditingLabel
                        ? `<input class="ui-seg-label-input" data-seg="${si}" value="${escapeAttr(seg.label)}" style="font:700 12.5px system-ui;color:#1a1a1a;border:1px solid #3d7fe0;border-radius:6px;padding:3px 6px;outline:none;flex:1;max-width:190px">`
                        : `<span style="font:700 12.5px system-ui;color:${isActive ? "#3d7fe0" : "#1a1a1a"}">${seg.label || "이름 없는 세그먼트"}</span>`
                }
                ${isActive && !isEditingLabel ? `<span style="font:700 10px system-ui;color:#3d7fe0;border:1px solid #3d7fe0;border-radius:999px;padding:1px 7px;flex:none">추가 중</span>` : ""}
                <span style="flex:1"></span>
                <span class="ui-seg-delete" data-seg="${si}" style="font:600 11px system-ui;color:rgba(0,0,0,.32);cursor:pointer;padding:2px 4px;flex:none">삭제</span>
            </div>`;
            if (seg.items.length === 0) {
                html += `<div style="margin-left:35px;margin-bottom:8px;font:500 11px system-ui;color:rgba(0,0,0,.35)">아직 장소가 없어요</div>`;
            }
            seg.items.forEach((item, ii) => {
                counter++;
                html += itemRowHtml(item, counter, si, ii);
            });
        });
        html += addSegBtnHtml;
        html += "</div>";
        return html;
    }

    function itemRowHtml(item, counter, si, ii) {
        const cat = CATS[CONTENT_TYPE_TO_CAT[item.contentTypeId]];
        const thumbStyle = item.firstImage ? `background-image:url(${item.firstImage});background-size:cover;background-position:center` : `background:${THUMB_PLACEHOLDER}`;
        const isEditingMemo = editingMemoKey === `${si}-${ii}`;
        const memoHtml = isEditingMemo
            ? `<input class="ui-item-memo-input" data-seg="${si}" data-item="${ii}" value="${escapeAttr(item.memo || "")}" placeholder="메모를 입력하세요" style="width:100%;box-sizing:border-box;border:1px solid #3d7fe0;border-radius:6px;padding:3px 6px;font:500 11px system-ui;outline:none;margin-top:3px">`
            : `<div class="ui-item-memo" data-seg="${si}" data-item="${ii}" style="font:500 11px system-ui;color:${item.memo ? "rgba(0,0,0,.5)" : "rgba(0,0,0,.3)"};margin-top:2px;cursor:pointer">${item.memo || "메모 추가"}</div>`;
        return `<div style="display:flex;align-items:center;gap:9px;margin-bottom:8px;margin-left:35px;position:relative">
            <div style="width:26px;height:26px;border-radius:50%;background:#fff;border:2px solid rgba(0,0,0,.15);display:flex;align-items:center;justify-content:center;font:700 11px system-ui;color:rgba(0,0,0,.55);flex:none">${counter}</div>
            <div style="flex:1;display:flex;align-items:center;gap:8px;background:#fff;border:1px solid rgba(0,0,0,.08);border-radius:12px;padding:8px;min-width:0">
                <div style="width:38px;height:38px;border-radius:8px;flex:none;${thumbStyle}"></div>
                <div style="flex:1;min-width:0">
                    <div style="display:flex;align-items:center;gap:5px">
                        <span style="font:700 12.5px system-ui;color:#1a1a1a">${item.title}</span>
                        <span style="font:600 10px system-ui;padding:1px 5px;border-radius:5px;color:${cat.color};background:${cat.color}1f;flex:none">${cat.label}</span>
                    </div>
                    ${memoHtml}
                </div>
                <span class="ui-item-delete" data-seg="${si}" data-item="${ii}" style="font:600 16px system-ui;color:rgba(0,0,0,.28);cursor:pointer;padding:2px 4px;flex:none">×</span>
            </div>
        </div>`;
    }

    function trayHtml(favs) {
        if (favs.length === 0) {
            return `<div style="padding:10px 16px 16px;border-top:1px solid rgba(0,0,0,.07)">
                <div style="font:500 11px system-ui;color:rgba(0,0,0,.4)">즐겨찾기한 장소가 없어요. 명소 상세 화면에서 하트를 눌러 추가해보세요.</div>
            </div>`;
        }
        return `<div style="padding:10px 16px 16px;border-top:1px solid rgba(0,0,0,.07)">
            <div style="font:700 11px system-ui;color:rgba(0,0,0,.45);margin-bottom:2px">즐겨찾기</div>
            <div style="font:500 11px system-ui;color:rgba(0,0,0,.35);margin-bottom:8px">위 타임라인에서 세그먼트를 탭하면 추가할 곳을 바꿀 수 있어요</div>
            <div style="display:flex;gap:8px;overflow-x:auto;padding-bottom:2px">
                ${favs
                    .map((f, i) => {
                        const cat = CATS[CONTENT_TYPE_TO_CAT[f.contentTypeId]];
                        const thumbStyle = f.firstImage ? `background-image:url(${f.firstImage});background-size:cover;background-position:center` : `background:${THUMB_PLACEHOLDER}`;
                        return `<div class="ui-fav-chip" data-i="${i}" style="flex:none;width:76px;cursor:pointer">
                            <div style="width:76px;height:58px;border-radius:10px;${thumbStyle}"></div>
                            <div style="font:600 11px system-ui;color:#1a1a1a;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${f.title}</div>
                            <div style="font:600 10px system-ui;color:${cat.color};margin-top:1px">${cat.label}</div>
                        </div>`;
                    })
                    .join("")}
            </div>
        </div>`;
    }

    function renderTimeline() {
        editPage.querySelector(".ui-course-timeline").innerHTML = timelineHtml();
        wireTimelineEvents();
    }

    async function renderTray() {
        const trayEl = editPage.querySelector(".ui-course-tray");
        trayEl.innerHTML = `<div style="padding:10px 16px 16px;border-top:1px solid rgba(0,0,0,.07)"><div style="font:500 11px system-ui;color:rgba(0,0,0,.4)">불러오는 중…</div></div>`;
        const favs = await getFavorites();
        trayEl.innerHTML = trayHtml(favs);
        wireTrayEvents(favs);
    }

    function wireTimelineEvents() {
        const tl = editPage.querySelector(".ui-course-timeline");

        tl.querySelectorAll(".ui-seg-header").forEach((h) => {
            h.addEventListener("click", (e) => {
                if (e.target.closest(".ui-seg-delete") || e.target.closest(".ui-seg-label-input")) return;
                activeSegIndex = Number(h.dataset.seg);
                renderTimeline();
            });
        });

        tl.querySelectorAll(".ui-seg-delete").forEach((btn) => {
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                const si = Number(btn.dataset.seg);
                showConfirm({
                    title: "세그먼트를 삭제할까요?",
                    message: "안에 들어있는 장소도 함께 삭제돼요.",
                    confirmText: "삭제",
                    cancelText: "취소",
                    onConfirm: () => {
                        currentCourse.segments.splice(si, 1);
                        if (activeSegIndex >= currentCourse.segments.length) activeSegIndex = Math.max(0, currentCourse.segments.length - 1);
                        if (editingSegIndex === si) editingSegIndex = null;
                        markDirty();
                        renderTimeline();
                    },
                });
            });
        });

        tl.querySelectorAll(".ui-seg-label-input").forEach((inp) => {
            inp.focus();
            inp.select();
            const commit = () => {
                const si = Number(inp.dataset.seg);
                currentCourse.segments[si].label = inp.value.trim() || "이름 없는 세그먼트";
                editingSegIndex = null;
                markDirty();
                renderTimeline();
            };
            inp.addEventListener("blur", commit);
            inp.addEventListener("keydown", (e) => {
                if (e.key === "Enter") inp.blur();
            });
        });

        tl.querySelectorAll(".ui-item-delete").forEach((btn) => {
            btn.addEventListener("click", () => {
                const si = Number(btn.dataset.seg);
                const ii = Number(btn.dataset.item);
                currentCourse.segments[si].items.splice(ii, 1);
                markDirty();
                renderTimeline();
            });
        });

        tl.querySelectorAll(".ui-item-memo").forEach((memoEl) => {
            memoEl.addEventListener("click", () => {
                editingMemoKey = `${memoEl.dataset.seg}-${memoEl.dataset.item}`;
                renderTimeline();
            });
        });

        tl.querySelectorAll(".ui-item-memo-input").forEach((inp) => {
            inp.focus();
            const commit = () => {
                const si = Number(inp.dataset.seg);
                const ii = Number(inp.dataset.item);
                currentCourse.segments[si].items[ii].memo = inp.value.trim();
                editingMemoKey = null;
                markDirty();
                renderTimeline();
            };
            inp.addEventListener("blur", commit);
            inp.addEventListener("keydown", (e) => {
                if (e.key === "Enter") inp.blur();
            });
        });

        const addSegBtn = tl.querySelector(".ui-add-seg-btn");
        if (addSegBtn) {
            addSegBtn.addEventListener("click", () => {
                currentCourse.segments.push({ label: "새 세그먼트", items: [] });
                activeSegIndex = currentCourse.segments.length - 1;
                editingSegIndex = currentCourse.segments.length - 1;
                markDirty();
                renderTimeline();
            });
        }
    }

    function wireTrayEvents(favs) {
        editPage.querySelectorAll(".ui-fav-chip").forEach((chip) => {
            chip.addEventListener("click", () => {
                if (currentCourse.segments.length === 0) return; // 세그먼트가 있어야 추가할 곳이 있음
                const item = favs[Number(chip.dataset.i)];
                currentCourse.segments[activeSegIndex].items.push({ ...item, memo: "" });
                markDirty();
                renderTimeline();
            });
        });
    }

    // 저장 성공 시 true, 실패 시 false를 반환(실패하면 에러 알림을 띄우고 화면 전환은 호출부에서 하지 않게 함)
    async function saveCourse() {
        if (isSaving) return false;
        isSaving = true;
        try {
            const wasNew = isNewCourse;
            if (isNewCourse) {
                const created = await createCourseApi(currentCourse);
                currentCourse.id = created.courseId;
                isNewCourse = false;
            } else {
                await replaceCourseApi(currentCourse.id, currentCourse);
            }
            track("course_save", { is_new: wasNew }); // 전환 지표(보조) — 서버 저장이 성공한 뒤에만
            hasUnsavedChanges = false;
            showToast("코스를 저장했어요");
            return true;
        } catch (err) {
            console.error("코스 저장에 실패했어요:", err);
            showAlert({ title: "저장에 실패했어요", message: "네트워크 상태를 확인하고 다시 시도해주세요." });
            return false;
        } finally {
            isSaving = false;
        }
    }

    editPage.querySelector(".ui-course-edit-title").addEventListener("input", (e) => {
        currentCourse.title = e.target.value;
        markDirty();
    });

    editPage.querySelector(".ui-course-save-btn").addEventListener("click", async () => {
        const ok = await saveCourse();
        if (ok) closeEditToList();
    });

    editPage.querySelector(".ui-course-edit-delete").addEventListener("click", () => {
        if (isNewCourse) {
            // 아직 저장 안 된 새 코스 — 백엔드에 아무것도 없으니 그냥 나가면 끝
            closeEditToList();
            return;
        }
        showConfirm({
            title: "코스를 삭제할까요?",
            message: `"${currentCourse.title || "제목 없는 코스"}"와 그 안의 모든 세그먼트·장소가 삭제돼요.`,
            confirmText: "삭제",
            cancelText: "취소",
            onConfirm: async () => {
                try {
                    await deleteCourseApi(currentCourse.id);
                    closeEditToList();
                } catch (err) {
                    console.error("코스 삭제에 실패했어요:", err);
                    showAlert({ title: "삭제에 실패했어요", message: "네트워크 상태를 확인하고 다시 시도해주세요." });
                }
            },
        });
    });

    function backFromEdit() {
        if (!hasUnsavedChanges) {
            closeEditToList();
            return;
        }
        showConfirm({
            title: "변경사항을 저장할까요?",
            message: "저장하지 않으면 지금까지 수정한 내용이 사라져요.",
            confirmText: "저장",
            cancelText: "저장 안 함",
            onConfirm: async () => {
                const ok = await saveCourse();
                if (ok) closeEditToList();
            },
            onCancelButton: closeEditToList,
        });
    }

    function backFromList() {
        listPage.style.display = "none";
        mapEl.style.visibility = ""; // 코스 설정 전체를 벗어나는 지점 — 여기서 지도 복원
    }

    // 내비게이션 바 뒤로가기 — 확인창 > 편집 > 목록 순으로 닫음
    registerBackLayer({ priority: 40, isOpen: () => confirmOverlay.style.display === "flex", close: () => (confirmOverlay.style.display = "none") });
    registerBackLayer({ priority: 30, isOpen: () => editPage.style.display === "flex", close: backFromEdit });
    registerBackLayer({ priority: 25, isOpen: () => listPage.style.display === "flex", close: backFromList });
    listPage.querySelector(".ui-course-new-btn").addEventListener("click", startNewCourse);

    return {
        open() {
            mapEl.style.visibility = "hidden";
            renderList();
            listPage.style.display = "flex";
        },
    };
}
