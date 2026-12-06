/// <reference types="node" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/** Local port for dev and preview. Set OVERTONE_PORT to run two checkouts side by side. */
const port = Number(process.env.OVERTONE_PORT ?? 4186);
const server = { host: '127.0.0.1', port, strictPort: true };

export default defineConfig({ plugins: [react()], base: '/overtone/', server, preview: server });
