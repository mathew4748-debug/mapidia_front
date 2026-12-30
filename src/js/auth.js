// AK(익명 식별키) 초기화 — 앱 시작 시 1회만 getAnonymousKey()를 호출해서 메모리에 저장해두고,
// 이후 모든 /api/users/* 요청에 anonymousKey 헤더로 실어 보냄(핸드오프 문서 "로그인 방식" 참고).
//
// 유효한 해시를 못 받으면(앱인토스 웹뷰가 아니거나 샌드박스 mock 응답 모양이 다른 경우) 에러를 던짐 —
// 임시 키로 대체하지 않음(대체 시 매번 다른 사용자로 인식되고, 브라우저 테스트에서 DB에 dev- 값이 쌓이는 문제가 있었음).
// 호출부(favoritesStore.js/coursePlanner.js)가 이미 이런 실패를 잡아서 처리하고 있어서 별도 처리 불필요.

import { getAnonymousKey } from "@apps-in-toss/web-framework";

let anonymousKeyPromise = null;

async function resolveAnonymousKey() {
    const result = await getAnonymousKey();
    if (!result || result.type !== "HASH" || !result.hash) {
        throw new Error(`getAnonymousKey()가 유효한 해시를 반환하지 않았어요: ${JSON.stringify(result)}`);
    }
    return result.hash;
}

// 여러 곳에서 동시에 불러도 실제 호출은 한 번만 일어나게(Promise를 캐싱)
export function getAnonymousKeyOnce() {
    if (!anonymousKeyPromise) {
        anonymousKeyPromise = resolveAnonymousKey();
    }
    return anonymousKeyPromise;
}
