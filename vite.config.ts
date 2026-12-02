import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  base: './',
  root: path.resolve(__dirname, 'src/renderer'),
  build: {
    outDir: path.resolve(__dirname, 'dist'),
    emptyOutDir: true,
  },
  resolve: {
    alias: {
      'maglev-engine': path.resolve(__dirname, 'src/shims/maglev-engine.ts'),
      'expo-sqlite/kv-store': path.resolve(__dirname, 'src/shims/kv-store.ts'),
      'expo-sqlite': path.resolve(__dirname, 'src/shims/expo-sqlite.ts'),
      'expo-secure-store': path.resolve(__dirname, 'src/shims/expo-secure-store.ts'),
      'expo-constants': path.resolve(__dirname, 'src/shims/expo-constants.ts'),
      'expo-document-picker': path.resolve(__dirname, 'src/shims/expo-document-picker.ts'),
      'expo-file-system': path.resolve(__dirname, 'src/shims/expo-file-system.ts'),
      'expo-modules-core': path.resolve(__dirname, 'src/shims/expo-modules-core.ts'),
      'expo-router': path.resolve(__dirname, 'src/shims/expo-router.ts'),
      'react-native': path.resolve(__dirname, 'src/shims/react-native.ts'),
      '@constants': path.resolve(__dirname, 'constants'),
      '@utils': path.resolve(__dirname, 'utils'),
      '@shared': path.resolve(__dirname, 'src/shared'),
    },
  },
});
