import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** build id: the app compares it with version.json and reloads itself past stale caches */
const BUILD_ID = Date.now().toString(36);
const versionFile = { name: 'version-file', generateBundle(this: { emitFile: (f: { type: 'asset'; fileName: string; source: string }) => void }) { this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: BUILD_ID }) }); } };

export default defineConfig(({ mode }) => ({
  base: './',
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
  build: mode === 'single'
    ? { outDir: 'dist-single', assetsInlineLimit: 100_000_000, chunkSizeWarningLimit: 5000 }
    : { outDir: 'dist', target: 'es2022', chunkSizeWarningLimit: 1500 },
  publicDir: mode === 'single' ? false : 'public',
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  plugins: mode === 'single' ? [viteSingleFile()] : [versionFile],
}));
