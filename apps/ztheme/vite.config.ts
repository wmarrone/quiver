import path from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// public/favicon_io and public/favicon.svg are symlinks into packages/core-ui/src/assets
// (single source of truth). Vite resolves them into real files in dist on build.

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5174,
    /** Fail fast if an old Vite is still bound to 5174 (common after incomplete Ctrl+C). */
    strictPort: true,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      // Match apps/web so workspace packages resolve the same in dev (prebundle / deep imports).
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
})
