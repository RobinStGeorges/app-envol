import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { VitePWA } from 'vite-plugin-pwa';

// L'app est servie sous https://lepetitperchoir.fr/envol/ par le routeur du portail.
// En dev, http://localhost:5183/envol/sandbox.html ouvre le bac à sable de vol (sans connexion).
export default defineConfig({
  base: '/envol/',
  server: { port: 5183, strictPort: true },
  preview: { port: 5183 },
  plugins: [
    svelte(),
    VitePWA({
      registerType: 'prompt',
      manifest: false, // seul le portail est installable
      workbox: {
        navigateFallback: '/envol/index.html',
        navigateFallbackAllowlist: [/^\/envol\/(index\.html)?$/],
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html,svg}'],
        // Le mode réaliste (PC) n'est jamais pré-téléchargé : les téléphones ne l'utilisent pas.
        globIgnores: ['**/realiste-*.js', '**/ez-tree*.js'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024, // Three.js pèse ~700 Ko
        // Cartes en modèle 3D (maison) : gardées sur le téléphone après la première visite.
        runtimeCaching: [
          {
            urlPattern: /\/envol\/(textures\/|assets\/(realiste|ez-tree)[^/]*\.js$)/,
            handler: 'CacheFirst',
            options: { cacheName: 'envol-realiste', cacheableResponse: { statuses: [0, 200] } },
          },
          {
            urlPattern: /\/envol\/(cartes|oiseaux|apercus)\//,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'envol-cartes', cacheableResponse: { statuses: [0, 200] } },
          },
        ],
      },
    }),
  ],
});
