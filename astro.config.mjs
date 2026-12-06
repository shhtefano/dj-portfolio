// @ts-check
import { defineConfig } from 'astro/config';

import tailwindcss from '@tailwindcss/vite';

import react from '@astrojs/react';
import adminApiIntegration from './src/integrations/adminApi.mjs';

// https://astro.build/config
export default defineConfig({
  vite: {
    plugins: [tailwindcss()],
    server: {
      watch: {
        ignored: ['**/src/data/**']
      }
    }
  },

  integrations: [react(), adminApiIntegration()]
});