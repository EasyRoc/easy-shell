// 浏览器 mock 预览专用配置（无 Electron，api 落到 mockApi）
// 用法：npx vite --config vite.mock.config.ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  root: 'src/renderer',
  plugins: [react()],
  server: {
    port: 5199,
    strictPort: true
  }
})
