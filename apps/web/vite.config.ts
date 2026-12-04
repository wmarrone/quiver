import path from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// public/favicon_io is a symlink into packages/core-ui/src/assets/favicon_io
// (single source of truth). Vite resolves it into real files in dist on build.

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@quiver/api-client': path.resolve(__dirname, '../../packages/api-client/src/index.ts'),
      '@quiver/types': path.resolve(__dirname, '../../packages/types/src/index.ts'),
      '@quiver/care-presenter': path.resolve(
        __dirname,
        '../../packages/care-presenter/src/index.ts',
      ),
      '@quiver/definitions': path.resolve(__dirname, '../../packages/definitions/src/index.ts'),
      '@quiver/core-ui/components': path.resolve(
        __dirname,
        '../../packages/core-ui/src/components',
      ),
      '@quiver/core-ui/lib': path.resolve(__dirname, '../../packages/core-ui/src/lib'),
      '@quiver/core-ui/hooks': path.resolve(__dirname, '../../packages/core-ui/src/hooks'),
      '@quiver/core-ui/styles': path.resolve(__dirname, '../../packages/core-ui/src/styles'),
      '@quiver/core-ui/layouts': path.resolve(__dirname, '../../packages/core-ui/src/layouts'),
      '@quiver/core-ui/assets': path.resolve(__dirname, '../../packages/core-ui/src/assets'),
    },
  },
  server: {
    // Bind every interface. The default `localhost` host resolves to ::1 only, so
    // browsers that open 127.0.0.1 get a refused connection.
    host: true,
    proxy: {
      '/api': { target: 'http://127.0.0.1:3000', changeOrigin: true },
      // API owns most /auth/* (callback, session, initiate POST, OTP, …).
      // SPA owns GET /auth/initiate and GET /auth/select-org — bypass so full-page
      // redirects after multi-org login are not swallowed by Express ("Cannot GET").
      '/auth': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
        bypass(req) {
          const pathOnly = (req.url ?? '').split('?')[0] ?? ''
          const spaAuthPages = pathOnly === '/auth/initiate' || pathOnly === '/auth/select-org'
          if (spaAuthPages && (req.method === 'GET' || req.method === 'HEAD')) {
            return req.url
          }
        },
      },
    },
  },
})
