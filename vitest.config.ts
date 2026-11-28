import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
  },
  resolve: {
    alias: {
      '@aevra/shared': path.resolve(__dirname, '../../shared/types/index.ts'),
      'react-native': path.resolve(__dirname, 'src/__tests__/mocks/reactNativeMock.ts'),
    },
  },
});
