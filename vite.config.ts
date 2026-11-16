import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Tauri 가 콘솔을 쓰므로 Vite 가 화면을 지우면 로그가 섞여 사라진다.
  clearScreen: false,
  // tauri.conf.json 의 devUrl 과 반드시 같아야 한다. 5173(verilog_viz), 5174(IWAE) 는 이미 쓰고 있다.
  // src-tauri/target 은 cargo 가 잠근 채 쓰므로 감시하면 EBUSY 로 죽는다.
  server: { port: 5175, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
})
