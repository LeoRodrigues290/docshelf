import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import path from 'node:path';

// Decoders and font data that pdf.js loads on demand, only for the files that need them.
const PDFJS_RESOURCES = [
  { from: 'cmaps/*', to: 'cmaps' },
  { from: 'iccs/*', to: 'iccs' },
  { from: 'standard_fonts/*', to: 'standard_fonts' },
  { from: 'wasm/{jbig2,openjpeg,qcms_bg}*', to: 'wasm' },
];

export default defineConfig({
  plugins: [
    react(),
    viteStaticCopy({
      targets: PDFJS_RESOURCES.map(({ from, to }) => ({
        src: `node_modules/pdfjs-dist/${from}`,
        dest: `pdfjs/${to}`,
      })),
    }),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      // The manifest sits behind the same login as the app, so it is requested with cookies.
      useCredentials: true,
      manifest: {
        name: 'DocShelf',
        short_name: 'DocShelf',
        description: 'Document reader, editor, and organizer with inline annotations.',
        theme_color: '#F5F0E6',
        background_color: '#F5F0E6',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff,woff2,mjs}'],
        globIgnores: ['pdfjs/**'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: '/index.html',
        // Login pages and callbacks must reach the network.
        navigateFallbackDenylist: [/^\/api\//, /^\/cdn-cgi\//],
        runtimeCaching: [
          {
            urlPattern: ({ sameOrigin, url }) => sameOrigin && url.pathname.startsWith('/pdfjs/'),
            handler: 'CacheFirst',
            options: { cacheName: 'pdfjs-resources' },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    // The editor chunk is loaded on demand.
    chunkSizeWarningLimit: 550,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('react-dom') || id.includes('react-router') || id.includes('/react/')) {
            return 'vendor-react';
          }
          if (id.includes('react-markdown') || id.includes('remark-') || id.includes('rehype-')) {
            return 'vendor-markdown';
          }
          if (id.includes('@codemirror/')) {
            return 'vendor-editor';
          }
          return undefined;
        },
      },
    },
  },
});
