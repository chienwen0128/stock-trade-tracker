import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      // 本地開發時，將 /api/yahoo-tw 直接轉發至 Yahoo Finance，零延遲且無 CORS 限制
      '/api/yahoo-tw': {
        target: 'https://query1.finance.yahoo.com',
        changeOrigin: true,
        secure: false, // ✅ 允許公司防火牆或防毒軟體的自簽 SSL 憑證鏈
        rewrite: (path) => path.replace(/^\/api\/yahoo-tw/, ''),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        },
      },
    },
  },
})
