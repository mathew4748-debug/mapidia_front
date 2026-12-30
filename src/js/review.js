// 리뷰 요청 — 앱에 5분 이상 머문 사용자가 즐겨찾기를 추가한 순간(가치를 느낀 시점)에 요청함.
// 실제로 리뷰 화면이 뜰지는 토스가 정함(피로도 정책, 이미 리뷰한 사용자는 안 뜸). 결과도 알 수 없어서 화면 흐름은 여기에 의존하지 않음.
import { Review } from "@apps-in-toss/web-framework";
import { getDwellSeconds } from "./dwell.js";

const MIN_DWELL_SEC = 5 * 60; // 화면에 보인 시간 기준(백그라운드 시간 제외)
let requested = false; // 한 세션에 한 번만 — 앱인토스 가이드: 같은 세션에서 반복 호출하지 않기

// 즐겨찾기 흐름 안에서 부르므로 어떤 경우에도 에러를 밖으로 던지지 않음.
export function requestReviewIfEngaged() {
    if (requested || getDwellSeconds() < MIN_DWELL_SEC) return;
    try {
        if (!Review.request.isSupported()) return; // 토스앱 5.253.0 미만
        requested = true;
        Review.request().catch((err) => console.warn("리뷰 요청에 실패했어요:", err));
    } catch (err) {
        console.warn("리뷰 요청에 실패했어요:", err);
    }
}
