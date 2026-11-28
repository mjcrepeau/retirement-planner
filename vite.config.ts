import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { resolve } from 'node:path'
import type { Connect, Plugin } from 'vite'

// Static hosts (GitHub Pages) redirect /design to /design/, but Vite's dev and
// preview servers would hand /design to the planner's SPA fallback instead.
function designTrailingSlash(): Plugin {
  const redirect: Connect.NextHandleFunction = (req, res, next) => {
    const [path, query] = (req.url ?? '').split('?')
    if (path.endsWith('/design')) {
      res.statusCode = 301
      res.setHeader('Location', `${path}/${query ? `?${query}` : ''}`)
      res.end()
      return
    }
    next()
  }
  return {
    name: 'design-trailing-slash',
    configureServer: server => void server.middlewares.use(redirect),
    configurePreviewServer: server => void server.middlewares.use(redirect),
  }
}

// https://vite.dev/config/
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [react(), tailwindcss(), designTrailingSlash()],
  build: {
    rollupOptions: {
      // Two pages: the planner, and the living design-system reference at
      // /design/, which renders the same tokens and components.
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        design: resolve(import.meta.dirname, 'design/index.html'),
      },
      output: {
        // Split recharts and its d3 dependencies into their own vendor
        // chunk to keep the main bundle under the 500 kB warning limit.
        manualChunks: (id) => {
          if (
            id.includes('node_modules/recharts') ||
            id.includes('node_modules/victory-vendor') ||
            id.includes('node_modules/d3-')
          ) {
            return 'recharts-vendor'
          }
        },
      },
    },
  },
})
