import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { mockApi } from './src/mock/api'

const proxy = { '/api': process.env.TRIPFLOW_BACKEND_URL || 'http://127.0.0.1:5080' }

export default defineConfig(({ command, mode }) => ({
  publicDir: 'src/public',
  plugins: [react(), mode === 'pages' && {
    name: 'pages-offline',
    transformIndexHtml: () => [{
      tag: 'meta', injectTo: 'head-prepend',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: "connect-src 'none'; form-action 'none'; base-uri 'none'" },
    }],
  }, command === 'serve' && mode === 'mock' && mockApi()],
  server: mode === 'mock' ? { host: '127.0.0.1' } : { proxy },
  preview: { proxy },
}))
