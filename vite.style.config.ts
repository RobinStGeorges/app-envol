// Construction de la scène test (style.html) en page autonome : chemins relatifs, sans PWA, avec
// seulement les fichiers dont elle a besoin (la maquette de la maison et la mésange).
import { defineConfig } from 'vite';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { Plugin } from 'vite';

function fichiers(): Plugin {
  return {
    name: 'scene-test-fichiers',
    apply: 'build',
    closeBundle() {
      const out = 'dist-style';
      renameSync(`${out}/style.html`, `${out}/index.html`);
      for (const f of ['cartes/maison.glb', 'oiseaux/mesange-pc.glb', 'oiseaux/mesange-mobile.glb']) {
        mkdirSync(`${out}/${f.split('/')[0]}`, { recursive: true });
        // Le .glb voyage dans un module JavaScript (base64) : voir src/style/glb.ts.
        writeFileSync(`${out}/${f}.js`, `export default "${readFileSync(`public/${f}`).toString('base64')}";\n`);
      }
    },
  };
}

export default defineConfig({
  base: './',
  publicDir: false,
  define: { __ASSET_VERSIONS__: '{}' },
  build: {
    outDir: 'dist-style',
    emptyOutDir: true,
    rollupOptions: { input: 'style.html' },
    chunkSizeWarningLimit: 1500,
  },
  plugins: [fichiers()],
});
