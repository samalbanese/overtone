/// <reference types="node" />
import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

/** Local port for dev and preview. Set OVERTONE_PORT to run two checkouts side by side. */
const port = Number(process.env.OVERTONE_PORT ?? 4186);
const server = { host: '127.0.0.1', port, strictPort: true };

export default defineConfig({
  plugins: [react()],
  base: '/overtone/',
  server,
  preview: server,
  // Agent worktrees live in .claude/worktrees inside the checkout; their copies of the tests are not this checkout's.
  test: { exclude: [...configDefaults.exclude, '.claude/**'] },
});
