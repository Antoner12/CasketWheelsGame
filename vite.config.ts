import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Гроб на колёсиках',
        short_name: 'Гроб',
        lang: 'ru',
        display: 'standalone',
        start_url: './',
        scope: './',
        background_color: '#11121b',
        theme_color: '#11121b',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{html,js,css,png,webmanifest}'],
      },
    }),
  ],
});
