import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { mockApi } from './src/mock/api'

const proxy = { '/api': process.env.TRIPFLOW_BACKEND_URL || 'http://127.0.0.1:5080' }

export default defineConfig(({ command, mode }) => ({
  publicDir: 'src/public',
  plugins: [react(), command === 'serve' && mode === 'mock' && mockApi()],
  server: mode === 'mock' ? { host: '127.0.0.1' } : { proxy },
  preview: { proxy },
}))
