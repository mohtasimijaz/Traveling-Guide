import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // The admin site reuses the app's opening-hours and URL helpers from ../app/src/lib.
  server: { port: 5174, fs: { allow: ['..'] } },
  test: {
    environment: 'jsdom',
  },
} as any);
