import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createServer } from './server'

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  process.stdout.write(
    'waveformer-mcp: MCP server for Waveformer timing diagrams (stdio).\n\n' +
      'Usage: waveformer-mcp\n' +
      'Env:   WAVEFORMER_MCP_ROOT  confine all file paths to this folder\n' +
      '       WAVEFORMER_FONT_DIR  extra font folder for PNG rendering\n',
  )
  process.exit(0)
}

const { server } = createServer()
await server.connect(new StdioServerTransport())
