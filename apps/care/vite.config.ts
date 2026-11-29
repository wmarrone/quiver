import path from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// public/favicon_io is a symlink into packages/core-ui/src/assets/favicon_io
// (single source of truth). Vite resolves it into real files in dist on build.

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@quiver/api-client': path.resolve(__dirname, '../../packages/api-client/src/index.ts'),
      '@quiver/types': path.resolve(__dirname, '../../packages/types/src/index.ts'),
      '@quiver/care-presenter': path.resolve(
        __dirname,
        '../../packages/care-presenter/src/index.ts',
      ),
      '@quiver/core-ui/components': path.resolve(
        __dirname,
        '../../packages/core-ui/src/components',
      ),
      '@quiver/core-ui/lib': path.resolve(__dirname, '../../packages/core-ui/src/lib'),
      '@quiver/core-ui/styles': path.resolve(__dirname, '../../packages/core-ui/src/styles'),
    },
  },
  server: {
    port: 3002,
    proxy: {
      '/guest': { target: 'http://127.0.0.1:3000', changeOrigin: true },
    },
  },
})
