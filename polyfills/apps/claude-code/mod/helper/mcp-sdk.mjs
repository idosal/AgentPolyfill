// Host adapters share the renderer’s locked MCP SDK installation.
export { Client } from '@modelcontextprotocol/sdk/client/index.js';
export { Server } from '@modelcontextprotocol/sdk/server/index.js';
export { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
export { ListToolsRequestSchema, CallToolRequestSchema, ReadResourceRequestSchema,
  ListResourcesRequestSchema, ListResourceTemplatesRequestSchema } from '@modelcontextprotocol/sdk/types.js';
