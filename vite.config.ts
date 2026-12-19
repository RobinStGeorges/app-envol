import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { VitePWA } from 'vite-plugin-pwa';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

// ez-tree (arbres du mode réaliste) embarque ses ~20 textures en base64 dans son code : 4 Mo de JavaScript
// à télécharger et à analyser. À la construction, on les sort en vraies images (plus légères, décodées à
// part, gardées en cache) ; le code ne garde que leur adresse.
function ezTreeTextures(): Plugin {
  return {
    name: 'ez-tree-textures',
    apply: 'build',
    transform(code, id) {
      if (!/ez-tree[\\/]build[\\/]ez-tree\.es\.js$/.test(id)) return null;
      let n = 0;
      const out = code.replace(/(["'])data:image\/(jpeg|png);base64,([A-Za-z0-9+/=]+)\1/g, (_m, _q, ext: string, b64: string) => {
        const ref = this.emitFile({ type: 'asset', name: `ez-tree-${n++}.${ext === 'jpeg' ? 'jpg' : 'png'}`, source: Buffer.from(b64, 'base64') });
        return `import.meta.ROLLUP_FILE_URL_${ref}`;
      });
      return n ? { code: out, map: null } : null;
    },
  };
}

// Empreinte de chaque carte, modèle d'oiseau et image d'aperçu : ajoutée à l'adresse (?v=…) pour qu'une
// nouvelle version soit téléchargée tout de suite, au lieu de resservir une fois l'ancienne depuis le cache.
function assetVersions(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const dir of ['cartes', 'oiseaux', 'apercus', 'textures']) {
    let files: string[] = [];
    try {
      files = readdirSync(`public/${dir}`);
    } catch {
      continue;
    }
    for (const f of files) out[`${dir}/${f}`] = createHash('sha1').update(readFileSync(`public/${dir}/${f}`)).digest('hex').slice(0, 10);
  }
  return out;
}

// L'app est servie sous https://lepetitperchoir.fr/envol/ par le routeur du portail.
// En dev, http://localhost:5183/envol/sandbox.html ouvre le bac à sable de vol (sans connexion).
export default defineConfig({
  base: '/envol/',
  define: { __ASSET_VERSIONS__: JSON.stringify(assetVersions()) },
  server: { port: 5183, strictPort: true },
  preview: { port: 5183 },
  plugins: [
    svelte(),
    ezTreeTextures(),
    VitePWA({
      registerType: 'prompt',
      manifest: false, // seul le portail est installable
      workbox: {
        navigateFallback: '/envol/index.html',
        navigateFallbackAllowlist: [/^\/envol\/(index\.html)?$/],
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html,svg,woff2}'],
        // Le mode réaliste (PC) n'est jamais pré-téléchargé : les téléphones ne l'utilisent pas.
        globIgnores: ['**/realiste-*.js', '**/ez-tree*.js'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024, // Three.js pèse ~700 Ko
        // Cartes en modèle 3D (maison) : gardées sur le téléphone après la première visite.
        runtimeCaching: [
          {
            urlPattern: /\/envol\/(textures\/|assets\/(realiste|ez-tree)[^/]*\.(js|jpg|png)$)/,
            handler: 'CacheFirst',
            options: { cacheName: 'envol-realiste', cacheableResponse: { statuses: [0, 200] } },
          },
          {
            urlPattern: /\/envol\/(cartes|oiseaux|apercus)\//,
            // Adresses versionnées (?v=empreinte) : une version donnée ne change jamais, on la garde ;
            // les anciennes versions sont évincées au-delà de 80 fichiers.
            handler: 'CacheFirst',
            options: { cacheName: 'envol-cartes-v2', cacheableResponse: { statuses: [0, 200] }, expiration: { maxEntries: 80 } },
          },
        ],
      },
    }),
  ],
});
