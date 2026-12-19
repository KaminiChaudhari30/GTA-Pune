import { defineConfig } from 'vite';

// base './' keeps the static build working from any sub-path / CDN deploy.
export default defineConfig({
  base: './',
});
