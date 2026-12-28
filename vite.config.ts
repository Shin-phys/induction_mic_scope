import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// GitHub Pages: https://shin-phys.github.io/induction_mic_scope/
export default defineConfig({
  base: '/induction_mic_scope/',
  plugins: [react(), tailwindcss()],
})
