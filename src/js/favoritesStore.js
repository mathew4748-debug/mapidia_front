// 즐겨찾기 — 백엔드 API(/api/users/favorites) 연동.
// 목록은 메모리에 캐싱해뒀다가 추가/삭제 성공 시 그 자리에서 갱신함(매번 새로 안 불러옴).
import { apiFetch } from "./userApi.js";
import { track } from "./track.js";
import { showToast } from "./toast.js";
import { requestReviewIfEngaged } from "./review.js";

let cache = null; // null = 아직 서버에서 안 받아옴
let inflight = null; // 동시에 여러 곳에서 불러도 요청은 한 번만 나가게

async function fetchFavorites() {
    try {
        const res = await apiFetch("/api/users/favorites");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
    } catch (err) {
        console.error("즐겨찾기 목록을 불러오지 못했어요:", err);
        return [];
    }
}

export async function getFavorites() {
    if (cache) return cache;
    if (!inflight) {
        inflight = fetchFavorites().then((list) => {
            cache = list;
            inflight = null;
            return cache;
        });
    }
    return inflight;
}

export async function isFavorite(contentId) {
    const list = await getFavorites();
    return list.some((f) => f.contentId === contentId);
}

// item: nearby/search 응답과 같은 스키마의 명소 객체.
// 반환값: 토글을 반영한 뒤 실제 즐겨찾기 상태(true=추가됨, false=해제됨) — API 호출이 실패하면 상태를 안 바꾸고 그대로 반환함.
export async function toggleFavorite(item) {
    const list = await getFavorites();
    const alreadyFav = list.some((f) => f.contentId === item.contentId);

    if (alreadyFav) {
        try {
            const res = await apiFetch(`/api/users/favorites/${item.contentId}`, { method: "DELETE" });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            cache = list.filter((f) => f.contentId !== item.contentId);
            showToast("즐겨찾기에서 뺐어요");
            return false;
        } catch (err) {
            console.error("즐겨찾기 삭제에 실패했어요:", err);
            showToast("즐겨찾기를 바꾸지 못했어요. 잠시 후 다시 시도해주세요");
            return true;
        }
    }

    try {
        const res = await apiFetch(`/api/users/favorites/${item.contentId}`, { method: "POST" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        cache = [...list, item];
        track("favorite_add", { content_id: item.contentId, content_type: item.contentTypeId }); // 전환 지표(대표) — 추가에 성공했을 때만
        showToast("즐겨찾기에 추가했어요");
        requestReviewIfEngaged(); // 조건(5분 이상 체류)·세션당 1회 제한은 review.js에서 확인
        return true;
    } catch (err) {
        console.error("즐겨찾기 추가에 실패했어요:", err);
        showToast("즐겨찾기를 바꾸지 못했어요. 잠시 후 다시 시도해주세요");
        return false;
    }
}
