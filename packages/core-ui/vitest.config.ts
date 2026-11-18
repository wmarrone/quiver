import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'node:path'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: ['src/**/__tests__/**/*.{test,spec}.{ts,tsx}'],
    setupFiles: ['./src/__tests__/setup.ts'],
    coverage: {
      enabled: true,
      provider: 'v8',
      include: [
        'src/components/bullseye/bullseye-chart.tsx',
        'src/components/audiogram/audg-data.ts',
        'src/components/audiogram/audiogram-symbols.tsx',
        'src/components/arrowSpeechIndex/asi-count-the-dots.ts',
        'src/components/arrowSpeechIndex/asi-audiogram-panel.tsx',
      ],
      thresholds: {
        perFile: true,
        statements: 90,
        branches: 90,
        functions: 90,
        lines: 90,
      },
    },
  },
  resolve: {
    alias: {
      '@quiver/core-ui/lib/utils': path.resolve(__dirname, './src/lib/utils.ts'),
      '@quiver/core-ui/components': path.resolve(__dirname, './src/components'),
      '@quiver/core-ui/lib': path.resolve(__dirname, './src/lib'),
      '@quiver/core-ui/hooks': path.resolve(__dirname, './src/hooks'),
    },
  },
})
