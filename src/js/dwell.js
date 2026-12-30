// 체류 시간 — 앱이 화면에 보이는 동안만 초를 세다가, 정해둔 시간(초)에 도달할 때마다 이벤트를 한 번씩 보냄.
// 콘솔 "핵심 지표"에서 dwell_time 이벤트의 seconds 파라미터 값(예: 60)을 골라 "1분 이상 체류한 유저" 같은 기준으로 쓸 수 있음.
// 백그라운드로 가 있거나 화면이 꺼져 있는 시간은 세지 않고, 앱을 다시 열면 0초부터 새로 셈(세션 단위).
import { track } from "./track.js";

const THRESHOLDS_SEC = [10, 30, 60, 180, 300, 600];

let seconds = 0; // 이번 세션에서 앱이 화면에 보인 누적 시간(초)

// 리뷰 요청(review.js)처럼 "얼마나 머물렀는지"를 확인해야 하는 곳에서 씀.
export function getDwellSeconds() {
    return seconds;
}

export function initDwellTracking() {
    const sent = new Set();

    setInterval(() => {
        if (document.visibilityState !== "visible") return;
        seconds += 1;
        if (THRESHOLDS_SEC.includes(seconds) && !sent.has(seconds)) {
            sent.add(seconds);
            track("dwell_time", { seconds });
        }
    }, 1000);
}
