import { defineConfig } from 'vite';

export default defineConfig({
    build: {
        rollupOptions: {
            output: {
                manualChunks: {
                    firebase: ['firebase/app', 'firebase/auth', 'firebase/firestore'],
                    charts: ['chart.js/auto'],
                    vendor: ['papaparse', 'lucide']
                }
            }
        }
    }
});
