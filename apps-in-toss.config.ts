import { defineConfig } from "@apps-in-toss/web-framework/config";

export default defineConfig({
  appName: "mapidia",

  brand: {
    // 화면에 노출될 앱의 기본 색상으로 바꿔주세요.
    primaryColor: "#3FD599"
  },

  permissions: [{ name: "geolocation", access: "access" }],
  webBundleDir: "dist"
});
