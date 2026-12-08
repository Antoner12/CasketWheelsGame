import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { gameTitle, lcdPalette } from './src/config.ts';

export default defineConfig({
  base: './',
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: `${gameTitle.firstLine} ${gameTitle.secondLine}`,
        short_name: gameTitle.firstLine,
        lang: 'ru',
        display: 'standalone',
        orientation: 'portrait',
        start_url: './',
        scope: './',
        background_color: lcdPalette.light,
        theme_color: lcdPalette.dark,
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{html,js,css,png,jpg,jpeg,webp,woff2,webmanifest}'],
      },
    }),
  ],
});
