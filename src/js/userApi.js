// 백엔드 호출 공통 헬퍼 — anonymousKey 헤더를 자동으로 실어 보냄(백엔드 요청 로그 집계의 기준 키).
import { getAnonymousKeyOnce } from "./auth.js";

export const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000";

export async function apiFetch(path, options = {}) {
    const anonymousKey = await getAnonymousKeyOnce();
    return fetch(`${API_BASE}${path}`, {
        ...options,
        headers: {
            ...(options.headers || {}),
            anonymousKey,
        },
    });
}
