import { restrictPanToKorea } from "./mapBounds.js";
import { initBannerAds } from "./bannerAd.js";
import { initDwellTracking } from "./dwell.js";
import { initExitConfirm } from "./exitConfirm.jsx";
import { initZoomUI } from "./zoomUI.js";

const MIN_ZOOM = 6; // 이 이하로는 축소 안 됨(한국 전체가 보이는 정도)

const mapOptions = {
    center: new naver.maps.LatLng(35.85, 127.8), // 한국 전체가 화면 한가운데 오는 위치
    zoom: MIN_ZOOM, // 앱을 처음 열면 최소 줌으로 시작해서 한국 전체가 보임
    minZoom: MIN_ZOOM,
    gl: true,
    customStyleId: "4dbe0ac9-e0d0-4164-b5c7-460700a78dfd",
    disableKineticPan: false, // 기본값이 true(관성 없음) — 손을 떼도 속도만큼 미끄러지다 서서히 멈추게 함
    scaleControl: false, // 축척(배율) 막대 숨김
    mapDataControl: false, // "© NAVER Corp." 저작권 문구 숨김(NAVER 로고는 네이버가 항상 노출로 고정해둠)
};

const map = new naver.maps.Map("map", mapOptions);

restrictPanToKorea(map);
initZoomUI(map);
initBannerAds();
initExitConfirm();
initDwellTracking(); // 체류 시간 이벤트(콘솔 핵심 지표용)
