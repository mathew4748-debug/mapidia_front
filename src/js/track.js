// 앱인토스 분석 이벤트 전송 — 콘솔 "핵심 지표 > 전환 지표"에 쓸 이벤트를 여기서 한 곳으로 보냄.
// 라이브(출시) 환경에서만 실제로 수집되고, 샌드박스·브라우저 목업에서는 콘솔 로그로만 찍힘. 실패해도 앱 동작엔 영향 없게 삼킴.
import { Analytics } from "@apps-in-toss/web-framework";

export function track(log_name, params = {}) {
    try {
        Promise.resolve(Analytics.log({ log_name, log_type: "event", params })).catch(() => {});
    } catch {
        // 분석 실패는 무시
    }
}
