import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

import aitDevtools from "@apps-in-toss/devtools/unplugin";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [aitDevtools.vite(), react()],
    server: {
      // 로컬 브라우저 테스트용 — 백엔드 CORS가 localhost origin을 안 열어줘서, 개발 중엔 같은 origin(/mapidia)으로
      // 요청하고 Vite가 서버로 대신 전달함(VITE_API_BASE_URL=/mapidia 와 짝, 서버 주소는 VITE_PROXY_TARGET). 빌드(.ait)엔 영향 없음.
      proxy: env.VITE_PROXY_TARGET ? { "/mapidia": { target: env.VITE_PROXY_TARGET, changeOrigin: true } } : undefined,
    },
  };
});
