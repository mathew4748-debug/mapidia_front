// 전국 관광정보 좌표를 최초 1회(또는 버전이 바뀌었을 때만) 받아 Cache API에 저장하고,
// 이후엔 네트워크 없이 재사용함 — zoomUI.js가 pan·zoom마다 백엔드를 부르지 않도록 하기 위함.
import { apiFetch } from "./userApi.js";

const CACHE_NAME = "mapidia-tourism-items-v1";
const CACHE_KEY = "/tourism-items";

async function readCache() {
    try {
        const cache = await caches.open(CACHE_NAME);
        const res = await cache.match(CACHE_KEY);
        if (!res) return null;
        return await res.json();
    } catch (err) {
        // 프라이빗 모드 등에서 Cache API 자체가 막혀있을 수 있음 — 없는 셈 치고 새로 받으면 됨.
        console.warn("캐시 읽기 실패(새로 받아옵니다):", err);
        return null;
    }
}

async function writeCache(payload) {
    try {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(CACHE_KEY, new Response(JSON.stringify(payload)));
    } catch (err) {
        console.warn("캐시 저장 실패(이번 세션은 그냥 메모리로만 씀):", err);
    }
}

async function fetchVersion() {
    const res = await apiFetch("/api/tourism/items/version");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    return body.version;
}

async function fetchAllItems() {
    const res = await apiFetch("/api/tourism/items/all");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json(); // [[contentId, contentTypeId, mapX, mapY, regnCd, signguCd], ...]
}

function toItem([contentId, contentTypeId, mapX, mapY, regnCd, signguCd]) {
    return { contentId, contentTypeId, mapX, mapY, regnCd, signguCd };
}

// 반환값: {contentId, contentTypeId, mapX, mapY, regnCd, signguCd} 객체 배열.
// 버전 확인 → 캐시 유효하면 네트워크 없이 반환, 아니면 벌크로 받아서 캐시 갱신 후 반환.
export async function loadTourismItems() {
    let serverVersion = null;
    try {
        serverVersion = await fetchVersion();
    } catch (err) {
        console.warn("버전 확인 실패 — 캐시가 있으면 일단 그걸로 진행합니다:", err);
    }

    const cached = await readCache();
    if (cached && serverVersion && cached.version === serverVersion) {
        return cached.items.map(toItem);
    }
    // 버전 확인 자체가 실패했는데 캐시는 있는 경우 — 새로 받으러 가지 말고 옛 캐시라도 씀(완전히 오프라인인 것보단 나음).
    if (cached && !serverVersion) {
        return cached.items.map(toItem);
    }

    const items = await fetchAllItems();
    await writeCache({ version: serverVersion, items });
    return items.map(toItem);
}
