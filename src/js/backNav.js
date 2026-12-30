// 앱인토스 내비게이션 바의 뒤로가기(backEvent) 하나로 앱 안의 모든 화면을 닫기 위한 레지스트리.
// 각 화면(검색·결과·상세·코스)이 "열려 있는지 / 어떻게 닫는지"를 등록해두면, 뒤로가기가 눌릴 때 가장 위에 떠 있는 화면부터 하나씩 닫음.
// 닫을 화면이 하나도 없으면 false를 돌려줌 → 호출한 쪽(exitConfirm)이 종료 확인창을 띄움.
const layers = [];

// priority가 클수록 위에 떠 있는 화면 — 확인창 > 상세 > 코스 편집 > 코스 목록 > 결과 > 검색 순
export function registerBackLayer({ priority, isOpen, close }) {
    layers.push({ priority, isOpen, close });
    layers.sort((a, b) => b.priority - a.priority);
}

export function handleBack() {
    const top = layers.find((l) => l.isOpen());
    if (!top) return false;
    top.close();
    return true;
}
