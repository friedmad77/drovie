/// <reference types="vitest" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: [path.resolve(__dirname, '../../testing/utilities/setup/setup.ts')],
    css: true,
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/cypress/**',
      '**/.{idea,git,cache,output,temp}/**',
      // Nested git worktrees (.claude/worktrees/*) are full checkouts of this repo.
      // Without this, Vitest globs into them and runs their backend Jest tests.
      '**/.claude/**',
      // NOTE: these are '**/'-prefixed so they also match inside any nested checkout.
      '**/backend/**', // Exclude all backend tests from frontend Vitest runner
      '**/testing/integration/api/**', // Backend API integration tests
      '**/testing/integration/external-services/**', // Backend service integration tests
      '**/testing/unit/backend/**', // Backend unit tests
      '**/push-relay/**' // Cloudflare Worker; its node:test suite runs in the backend CI job
    ],
    coverage: {
      reporter: ['text', 'json', 'html'],
      exclude: [
        'node_modules/',
        'dist/',
        'build/',
        '**/*.test.{ts,tsx}',
        '**/*.spec.{ts,tsx}',
        'testing/',
        'vite.config.ts',
        'tailwind.config.js',
        'postcss.config.js'
      ]
    }
  },
  resolve: {
    alias: {
      '@': '/src'
    }
  }
})