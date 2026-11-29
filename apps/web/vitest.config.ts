import path from 'path'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/__tests__/setup.ts'],
    // The Bullseye audiogram surface renders Recharts; CI chart tests sit near the 5s default.
    testTimeout: 30_000,
  },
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
      '@quiver/core-ui/lib/utils': path.resolve(
        __dirname,
        '../../packages/core-ui/src/lib/utils.ts',
      ),
      '@quiver/core-ui/lib': path.resolve(__dirname, '../../packages/core-ui/src/lib'),
      '@quiver/core-ui/hooks': path.resolve(__dirname, '../../packages/core-ui/src/hooks'),
      '@quiver/core-ui/styles/globals.css': path.resolve(
        __dirname,
        '../../packages/core-ui/src/styles/globals.css',
      ),
      '@quiver/core-ui/styles': path.resolve(__dirname, '../../packages/core-ui/src/styles'),
    },
  },
})
