/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const mediapipe = JSON.parse(readFileSync(new URL('./node_modules/@mediapipe/tasks-vision/package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
  define: { __MEDIAPIPE_VERSION__: JSON.stringify(mediapipe.version) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['logo.svg', 'apple-touch-icon-180x180.png'],
      manifest: {
        name: 'RaeBooth',
        short_name: 'RaeBooth',
        description: 'A terminal-art photo booth: turn images, videos and your webcam into living terminal art.',
        theme_color: '#07080a',
        background_color: '#07080a',
        display: 'standalone',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff,woff2}'],
        // The MediaPipe runtime is requested with a version query, so it is cached at runtime next to its wasm.
        globIgnores: ['**/node_modules/**/*', 'mediapipe/**'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        // The vision models and MediaPipe runtime are large, so they are cached on first use instead of precached.
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.includes('/models/') || url.pathname.includes('/mediapipe/'),
            handler: 'CacheFirst',
            options: { cacheName: 'tbm-vision-assets', expiration: { maxEntries: 30 } },
          },
        ],
      },
    }),
  ],
  worker: { format: 'es' },
  // The largest chunk is mediabunny (~770 kB), which is only loaded for video export and audio decoding.
  build: { chunkSizeWarningLimit: 1024 },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
