import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'node:path'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: ['src/**/__tests__/**/*.{test,spec}.{ts,tsx}'],
    setupFiles: ['./src/__tests__/setup.ts'],
    // Recharts in jsdom exceeds Vitest's 5s default on CI (QVR-68-AC5, AC7).
    testTimeout: 30_000,
    coverage: {
      enabled: true,
      provider: 'v8',
      include: [
        'src/components/bullseye/bullseye-chart.tsx',
        'src/components/audiogram/audg-data.ts',
        'src/components/audiogram/audiogram-symbols.tsx',
        'src/components/audiogram/audiogram-chart.tsx',
        'src/components/audiogram/audiogram-chart-layers.tsx',
        'src/components/audiogram/audiogram-display-key.ts',
        'src/components/audiogram/audiogram-display-legend.tsx',
        'src/components/audiogram/audiogram-comfort-series.ts',
        'src/components/audiogram/audiogram-comfort-layer.tsx',
        'src/components/audiogram/audiogram-speech-table.tsx',
        'src/components/audiogram/audiogram-masking-table.tsx',
        'src/components/audiogram/audiogram-status-markers.ts',
        'src/components/audiogram/audiogram-retained-measures.ts',
        'src/components/audiogram/audg-parse-tolerate.ts',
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
