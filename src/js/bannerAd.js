// 배너 광고(앱인토스 TossAds) — 전체 화면 페이지(검색·검색결과·상세·코스) 맨 아래에 한 줄씩 붙임.
// 광고 자체 UI(Ad 표기, 색, 문구)는 SDK가 그려주고 임의로 바꾸면 정책 위반이라, 여기선 자리(컨테이너)만 만들어 줌.
// TDS에는 광고 컴포넌트가 없어서(광고는 SDK가 직접 렌더링) 컨테이너는 TDS 구분선(Border) 톤의 얇은 선만 씀.
import { TossAds } from "@apps-in-toss/web-framework";
import { el } from "./dom.js";

// 개발 중엔 반드시 테스트 ID — 실제 ID로 테스트하면 정책 위반으로 봄. 출시 빌드는 .env 의 VITE_AD_GROUP_ID(콘솔에서 발급한 실제 ID)를 씀.
const AD_GROUP_ID = import.meta.env.VITE_AD_GROUP_ID || "ait-ad-test-banner-id";
const BANNER_HEIGHT = 96; // 고정형 권장 높이(너비는 항상 100%)

let state = "idle"; // idle → initializing → ready | unsupported
const waiting = new Set(); // 초기화가 끝나길 기다리는 슬롯들의 attach 함수

function settle(nextState) {
    state = nextState;
    const pending = [...waiting];
    waiting.clear();
    pending.forEach((fn) => fn());
}

// 앱 시작 시 한 번만(중복 호출하면 SDK가 에러를 냄). 토스 앱 5.241.0 미만·샌드박스·일반 브라우저에선 지원 안 돼서 광고 자리는 숨겨둠.
export function initBannerAds() {
    if (state !== "idle") return;
    let supported = false;
    try {
        supported = TossAds.initialize.isSupported();
    } catch (err) {
        console.warn("광고 지원 여부를 확인하지 못했어요:", err);
    }
    if (!supported) {
        state = "unsupported";
        return;
    }
    state = "initializing";
    try {
        TossAds.initialize({
            callbacks: {
                onInitialized: () => settle("ready"),
                onInitializationFailed: (error) => {
                    console.error("광고 SDK 초기화에 실패했어요:", error);
                    settle("unsupported");
                },
            },
        });
    } catch (err) {
        console.error("광고 SDK 초기화에 실패했어요:", err);
        settle("unsupported");
    }
}

// 배너 자리 — 광고 위에 가는 선 하나를 긋고 그 선에 "광고" 글씨를 걸쳐서(선 위에 겹침) 높이를 늘리지 않으면서 앱 콘텐츠와 구분함.
// 화면에 보일 때만 광고를 붙이고(attach), 숨겨지면 떼어냄(detach) — 겹쳐 쌓인 페이지마다 광고가 동시에 떠 있지 않게 하기 위해서.
// inline: 페이지 맨 아래가 아니라 본문 안(스크롤 끝)에 놓는 경우 — 아래쪽 안전영역 여백이 필요 없고 위쪽을 띄워 줌.
function createBannerSlot({ inline = false } = {}) {
    const wrap = el(`
        <div class="ui-ad" style="display:none;flex:none;background:#fff;${inline ? "margin-top:20px" : "padding-bottom:env(safe-area-inset-bottom)"}">
            <div style="position:relative;height:1px;background:rgba(0,0,0,.14)"><span style="position:absolute;left:12px;top:-7px;padding:0 6px;background:#fff;font:500 11px/14px system-ui;color:rgba(0,0,0,.45)">광고</span></div>
            <div class="ui-ad-target" style="width:100%;height:${BANNER_HEIGHT}px"></div>
        </div>
    `);
    const target = wrap.querySelector(".ui-ad-target");
    let attached = null;
    let wanted = false;

    function collapse() {
        wrap.style.display = "none"; // 보여줄 광고가 없거나 실패하면 빈 자리를 남기지 않음
    }

    function tryAttach() {
        if (!wanted || attached) return;
        if (state === "idle") initBannerAds();
        if (state === "unsupported") return;
        if (state !== "ready") {
            waiting.add(tryAttach); // 초기화가 끝나면 다시 시도
            return;
        }
        wrap.style.display = "block";
        try {
            attached = TossAds.attachBanner(AD_GROUP_ID, target, {
                theme: "auto",
                tone: "blackAndWhite",
                variant: "expanded",
                callbacks: {
                    onNoFill: collapse,
                    onAdFailedToRender: (payload) => {
                        console.warn("배너 광고를 그리지 못했어요:", payload?.error);
                        collapse();
                    },
                },
            });
        } catch (err) {
            console.error("배너 광고를 붙이지 못했어요:", err);
            collapse();
        }
    }

    return {
        el: wrap,
        attach() {
            wanted = true;
            tryAttach();
        },
        detach() {
            wanted = false;
            waiting.delete(tryAttach);
            attached?.destroy();
            attached = null;
            wrap.style.display = "none";
        },
    };
}

// pageEl(전체 화면 페이지) 맨 아래에 배너를 붙이고, 페이지가 보일 때만 광고가 뜨게 함.
// bodyEl을 주면 맨 아래 대신 그 본문 영역의 맨 끝에 붙임(상세 페이지: 버튼 줄 위, 본문 끝).
// 페이지를 열고 닫는 코드가 여러 곳에 흩어져 있어서, 그 코드를 건드리지 않고 style(display) 변화를 지켜봄.
// coveredBy를 주면 그 페이지가 위에 열려 있는 동안에도 광고를 뗌 — 위 페이지에 가려진 광고가 요청·노출로 잡히지 않게 하기 위해서
// (예: 결과 페이지는 상세 페이지가 위에 열려도 display는 그대로라 광고가 가려진 채 남음).
export function attachBannerToPage(pageEl, { bodyEl = null, coveredBy = null } = {}) {
    const slot = createBannerSlot({ inline: bodyEl !== null });
    (bodyEl || pageEl).appendChild(slot.el);
    const isShown = (e) => getComputedStyle(e).display !== "none";
    const sync = () => (isShown(pageEl) && !(coveredBy && isShown(coveredBy)) ? slot.attach() : slot.detach());
    const observer = new MutationObserver(sync);
    observer.observe(pageEl, { attributes: true, attributeFilter: ["style"] });
    if (coveredBy) observer.observe(coveredBy, { attributes: true, attributeFilter: ["style"] });
    sync();
}
