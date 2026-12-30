// 줌 레벨 → 화면 모드 매핑 (기획 메모: 줌아웃 행정구역 뱃지 / 줌인 개별 마커)
// 지도(zoomUI.js)뿐 아니라 검색·상세페이지에서도 "그 위치로 이동할 때 어느 줌으로 갈지" 계산에 같이 씀
export const ADMIN_MAX_ZOOM = 8;    // 이하: 광역(시/도) 뱃지
export const CLUSTER_MAX_ZOOM = 14; // 10~12: 시군구 클러스터
// 13+: 개별 마커
export const MY_LOCATION_ZOOM = 14; // "내 위치로" 이동할 때의 줌 — 주변 거리가 한눈에 보일 정도(예전 15는 너무 확대돼서 한 단계 낮춤)
