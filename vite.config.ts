/// <reference types="node" />
import { execFileSync } from 'node:child_process';
import type { Plugin } from 'vite';
import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

/** Local port for dev and preview. Set OVERTONE_PORT to run two checkouts side by side. */
const port = Number(process.env.OVERTONE_PORT ?? 4186);
const server = { host: '127.0.0.1', port, strictPort: true };

/** The commit being built: the CI's own value first, else the checkout's. Undefined when neither is a full sha. */
function builtCommit(): string | undefined {
  let sha =
    process.env.GITHUB_SHA || process.env.CF_PAGES_COMMIT_SHA || process.env.WORKERS_CI_COMMIT_SHA;
  if (!sha) {
    try {
      sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    } catch {
      return undefined;
    }
  }
  return /^[0-9a-f]{40}$/i.test(sha) ? sha.toLowerCase() : undefined;
}

/** Writes version.json beside index.html so the project dashboard can tell which commit is live. Never fails the build. */
function versionJson(): Plugin {
  return {
    name: 'version-json',
    apply: 'build',
    generateBundle() {
      const commit = builtCommit();
      if (!commit) {
        this.warn('version.json skipped: no commit sha found');
        return;
      }
      const source = JSON.stringify({ commit, builtAt: new Date().toISOString() }) + '\n';
      this.emitFile({ type: 'asset', fileName: 'version.json', source });
    },
  };
}

export default defineConfig({
  plugins: [react(), versionJson()],
  base: '/overtone/',
  server,
  preview: server,
  // Agent worktrees live in .claude/worktrees inside the checkout; their copies of the tests are not this checkout's.
  test: { exclude: [...configDefaults.exclude, '.claude/**'] },
});
