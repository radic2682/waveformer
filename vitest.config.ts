import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { environment: 'node', include: ['src/**/*.test.ts', 'mcp/**/*.test.ts', 'setup/ui/**/*.test.ts'], setupFiles: ['./src/test-setup.ts'] },
})
