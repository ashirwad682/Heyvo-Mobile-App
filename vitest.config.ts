import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  define: {
    __DEV__: true,
  },
  test: {
    environment: 'node',
    globals: true,
  },
  resolve: {
    alias: {
      '@aevra/shared': path.resolve(__dirname, '../../shared/types/index.ts'),
      'react-native': path.resolve(__dirname, 'src/__tests__/mocks/reactNativeMock.ts'),
      'expo-device': path.resolve(__dirname, 'src/__tests__/mocks/expoDeviceMock.ts'),
      'expo-notifications': path.resolve(__dirname, 'src/__tests__/mocks/expoNotificationsMock.ts'),
      'expo-local-authentication': path.resolve(__dirname, 'src/__tests__/mocks/expoLocalAuthMock.ts'),
    },
  },
});
