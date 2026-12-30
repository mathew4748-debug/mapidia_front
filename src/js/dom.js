// HTML 문자열로 DOM 엘리먼트를 만드는 공용 헬퍼 — zoomUI.js/search.js/detailPage.js가 공유해서 씀.
export function el(html) {
    const t = document.createElement("template");
    t.innerHTML = html.trim();
    return t.content.firstChild;
}
