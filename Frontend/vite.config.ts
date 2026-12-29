import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { mockApi } from './src/mock/api'

const proxy = { '/api': process.env.TRIPFLOW_BACKEND_URL || 'http://127.0.0.1:5080' }

export default defineConfig(({ command, mode }) => ({
  publicDir: 'src/public',
  // One city index serves both the planner and the static portal.
  build: mode === 'pages' ? {
    rollupOptions: {
      input: { index: 'index.html', notFound: '404.html', cities: 'src/mock/pagesCities.ts' },
      preserveEntrySignatures: 'strict',
      output: { entryFileNames: entry => entry.name === 'cities' ? 'cities.js' : 'assets/[name]-[hash].js' },
    },
  } : undefined,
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
