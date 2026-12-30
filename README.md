# 여행 여기로 (mapidia)

지도에서 전국의 관광지·문화시설·축제를 찾아보는 토스 미니앱(앱인토스)입니다. 앱인토스에 출시해 운영하고 있습니다.

이 저장소는 프론트엔드 코드입니다. 백엔드는 [mapidia_back](https://github.com/mathew4748-debug/mapidia_back)에 있습니다.

## 주요 기능

**지도**
- 축소하면 시/도별 개수, 확대하면 묶음(클러스터), 더 확대하면 핀이 보입니다.
- 관광지·문화시설·축제를 골라 볼 수 있고, 내 위치로 이동할 수 있습니다.
- 화면 안 장소가 200곳 이하이면 "이 화면 명소" 목록을 열 수 있습니다. 시트는 끌어서 세 단계 높이로 바꿉니다.
- 핀이나 목록의 장소를 고르면 지도에 이름이 표시되고, 한 번 더 누르면 상세 화면이 열립니다.

**상세 화면**
- 사진, 소개, 이용 안내, 홈페이지 링크, 전화 버튼
- 축제는 "진행 중" 또는 시작까지 남은 날짜(D-n) 표시

**검색**
- 장소 이름·주소 검색, 시/도·시군구 선택, 카테고리별 건수
- 관련도순·가까운순·이름순 정렬
- 가까운순은 내 위치를 서버로 보내지 않고 기기에서 거리를 계산합니다.

**즐겨찾기와 코스**
- 별도 회원가입 없이 앱인토스 익명 식별키로 저장합니다.
- 즐겨찾기한 장소를 구간별로 묶어 코스를 만들고 메모를 남깁니다.

## 기술 스택

| 기술 | 사용한 곳 |
|---|---|
| JavaScript, Vite | 앱 화면 (대부분 프레임워크 없이 작성) |
| React, TDS | 종료 확인창 |
| 네이버 지도 API v3 | 지도 표시 |
| Supercluster | 가까운 핀 묶기 |
| 앱인토스 SDK 3.x | 익명 식별키, 현재 위치, 분석 이벤트, 리뷰 요청, 배너 광고, 뒤로가기 |

## 구조

```mermaid
flowchart LR
    App["토스 미니앱<br/>네이버 지도 + Supercluster"] -->|HTTPS| API["FastAPI 백엔드"]
    API --> ORA[("Oracle")]
    API -->|검색| ES[("Elasticsearch + Nori")]
    SYNC["동기화 (매일 04시)"] --> TOUR["한국관광공사 TourAPI"]
    SYNC --> ORA
    SYNC --> ES
    API -.->|상세를 처음 열 때| TOUR
```

지도에 필요한 좌표는 전국분을 한 번에 받아 두고, 이동·확대할 때의 계산은 기기에서 합니다. 제목과 사진은 목록이나 상세에서 필요할 때만 가져옵니다.

## 코드 안내 (`src/js`)

| 구분 | 파일 |
|---|---|
| 시작점 | `main.js` |
| 지도 | `zoomUI.js`(핀·클러스터), `viewportList.js`(화면 안 목록), `zoomLevels.js`, `mapBounds.js`(이동 범위 제한), `tourismCache.js`(좌표 로딩), `regionLookup.js`, `geo.js`, `categories.js` |
| 화면 | `search.js`, `detailPage.js`, `coursePlanner.js`, `placeRow.js`(목록 행), `exitConfirm.jsx`, `backNav.js`, `toast.js`, `dom.js` |
| 데이터와 SDK | `userApi.js`, `auth.js`, `favoritesStore.js`, `track.js`, `dwell.js`(체류 시간), `review.js`, `bannerAd.js` |

## 담당

2인 프로젝트입니다. 저는 프론트엔드 전체와 백엔드 개발·구축을 맡았고, 팀원은 기획, 유지보수, 배포 관리를 맡았습니다. 개발에는 AI 코딩 도구(Claude Code)를 함께 사용했습니다.

## 참고

설정 파일(`vite.config.ts`, `apps-in-toss.config.ts`, tsconfig 등)과 `public/` 폴더는 올리지 않았습니다. 코드를 보여주기 위한 저장소라서 이 상태로는 빌드되지 않습니다.
