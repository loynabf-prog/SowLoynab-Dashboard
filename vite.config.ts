/// <reference types="vitest" />
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

// Build-Kennung: steckt im Code (__APP_VERSION__) und in /version.json. Die App
// vergleicht beides und laedt neu, wenn eine neuere Version live ist (swUpdate.ts).
const APP_VERSION = process.env.GITHUB_SHA?.slice(0, 12) || String(Date.now())
const versionDatei: Plugin = {
  name: 'version-json',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ v: APP_VERSION }) })
  },
}

// https://vitejs.dev/config/
// base wird beim GitHub-Pages-Build auf den Repo-Unterpfad gesetzt
// (via VITE_BASE im Workflow). Lokal und bei eigener Domain bleibt es "/".

export default defineConfig({
  base: process.env.VITE_BASE || '/',
  plugins: [react(), versionDatei],
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
  server: {
    port: 5173,
  },
  // Zwei Apps aus einem Repo: das CRM (index.html) und das Spiel (/spiel/).
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        spiel: fileURLToPath(new URL('./spiel/index.html', import.meta.url)),
      },
    },
  },
  // Die Tests pruefen reine Rechenlogik, reden also nie mit Supabase. Der
  // Zugang wird trotzdem beim Import geprueft -- deshalb hier Platzhalter,
  // damit "npm test" ohne eingerichtete .env.local laeuft.
  test: {
    // Edge Functions laufen in Deno und holen Pakete mit "npm:…". Die Tests
    // laufen in Node und kennen dieses Praefix nicht -- hier umgebogen, damit
    // sie dieselbe Datei pruefen koennen, die auch deployed wird.
    alias: [{ find: /^npm:(@?[^@]+(?:\/[^@]+)?)(?:@.*)?$/, replacement: '$1' }],
    env: {
      VITE_SUPABASE_URL: 'http://localhost:54321',
      VITE_SUPABASE_ANON_KEY: 'test-anon-key',
    },
  },
})
