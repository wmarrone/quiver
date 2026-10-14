import path from 'path'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
  resolve: {
    alias: {
      '@quiver/api-client': path.resolve(__dirname, '../../packages/api-client/src/index.ts'),
      '@quiver/types': path.resolve(__dirname, '../../packages/types/src/index.ts'),
      '@quiver/core-ui/components': path.resolve(
        __dirname,
        '../../packages/core-ui/src/components',
      ),
      '@quiver/core-ui/lib': path.resolve(__dirname, '../../packages/core-ui/src/lib'),
      '@quiver/core-ui/styles': path.resolve(__dirname, '../../packages/core-ui/src/styles'),
    },
  },
})
