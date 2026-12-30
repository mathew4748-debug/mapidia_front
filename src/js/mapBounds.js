// 대한민국 전체를 대략 감싸는 영역(제주/독도 포함) - 줌아웃/이동 범위 제한에 사용
export const KOREA_BOUNDS = new naver.maps.LatLngBounds(
    new naver.maps.LatLng(33.0, 124.5), // 남서(제주 남단 근처)
    new naver.maps.LatLng(38.7, 131.0)  // 북동(독도 근처)
);

// 화면 이동 범위를 한국 영역으로 제한: 지도가 멈춘 뒤(idle) 벗어나 있으면 직전 위치로 되돌림
// (bounds_changed는 드래그 도중 매 프레임 발동돼 panTo 애니메이션과 드래그가 충돌해 버벅거렸음 - idle로 변경해 해결)
export function restrictPanToKorea(map) {
    let lastValidCenter = map.getCenter();
    naver.maps.Event.addListener(map, 'idle', function () {
        const center = map.getCenter();
        if (KOREA_BOUNDS.hasLatLng(center)) {
            lastValidCenter = center;
        } else {
            map.panTo(lastValidCenter);
        }
    });
}
