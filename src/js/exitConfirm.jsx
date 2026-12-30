// 앱인토스 내비게이션 바의 뒤로가기는 앱 안의 화면(검색·결과·상세·코스)을 한 단계씩 닫고, 더 닫을 화면이 없을 때만 토스 TDS ConfirmDialog로 종료 확인창을 띄움.
// 앱 본문은 바닐라 JS라서, 이 확인창만 React로 따로 그려서(별도 root) 문서 끝에 붙임.
// 주의: 내비게이션 바의 X(닫기) 버튼은 앱인토스가 가로챌 수 있는 이벤트를 제공하지 않아서(graniteEvent는 backEvent/homeEvent뿐) 여기서 막지 못함.
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ConfirmDialog } from "@toss/tds-mobile";
import { TDSMobileAITProvider } from "@toss/tds-mobile-ait";
import { closeView, graniteEvent } from "@apps-in-toss/web-framework";
import { handleBack } from "./backNav.js";

function ExitConfirm() {
    const [open, setOpen] = useState(false);
    const openRef = useRef(false);
    openRef.current = open;

    useEffect(() => {
        // backEvent를 구독하면 기본 뒤로가기(=앱 종료)는 막히고 이 콜백만 실행됨. 확인창이 떠 있을 때 또 누르면 닫음.
        const unsubscribe = graniteEvent.addEventListener("backEvent", {
            onEvent: () => {
                if (openRef.current) return setOpen(false); // 확인창이 떠 있을 때 또 누르면 닫음
                if (!handleBack()) setOpen(true); // 열려 있는 화면(검색·결과·상세·코스)부터 닫고, 더 닫을 게 없으면 종료 확인창
            },
            onError: (error) => console.error("뒤로가기 이벤트를 구독하지 못했어요:", error),
        });
        return unsubscribe;
    }, []);

    return (
        <ConfirmDialog
            open={open}
            title={<ConfirmDialog.Title>앱을 종료할까요?</ConfirmDialog.Title>}
            description={<ConfirmDialog.Description>종료하면 토스 홈으로 돌아가요.</ConfirmDialog.Description>}
            cancelButton={<ConfirmDialog.CancelButton onClick={() => setOpen(false)}>취소</ConfirmDialog.CancelButton>}
            confirmButton={<ConfirmDialog.ConfirmButton onClick={() => closeView()}>종료하기</ConfirmDialog.ConfirmButton>}
            closeOnBackEvent={false} // 뒤로가기는 위에서 직접 처리(토글)하므로 TDS의 자동 닫힘과 겹치지 않게 끔
            onClose={() => setOpen(false)}
        />
    );
}

export function initExitConfirm() {
    const host = document.createElement("div");
    document.body.appendChild(host);
    createRoot(host).render(
        <TDSMobileAITProvider>
            <ExitConfirm />
        </TDSMobileAITProvider>
    );
}
