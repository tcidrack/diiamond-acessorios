import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    // admin.html: mesma aplicação, mas com o manifest do painel (instalar no iPhone abre em /admin)
    rollupOptions: { input: { main: 'index.html', admin: 'admin.html' } },
  },
})
