import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
// Stamp the shell with the commit it was built from, so api/prerender.js can tell
// whether a shell it fetched belongs to its own deployment (see getTemplate there).
const buildId = process.env.VERCEL_GIT_COMMIT_SHA || ''
const stampBuild = {
  name: 'evl-build-id',
  transformIndexHtml(html: string) {
    return buildId ? html.replace('<head>', `<head>\n    <meta name="evl-build" content="${buildId}" />`) : html
  },
}

export default defineConfig({
  plugins: [react(), stampBuild],
  build: {
    rollupOptions: {
      output: {
        // Stable vendor chunks so app-code changes don't bust framework caches
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-ui': ['@chakra-ui/react', '@chakra-ui/icons', '@emotion/react', '@emotion/styled', 'framer-motion'],
          'vendor-data': ['axios', '@tanstack/react-query', '@supabase/supabase-js'],
        },
      },
    },
  },
})
