# mcp-metmuseum

Minimal MCP server that wraps The Met Collection API.

## Tools

- `list-departments` → GET `/departments`
- `search-objects` → GET `/search` with Met filters
- `get-object` → GET `/objects/{objectID}`

Search and object lookups also publish **Resources** (object page + thumbnail) to the MCP host.

## Quick start

```bash
npm i
npm run dev    # during development
# or:
npm run build && npm start
```

## Claude Desktop config

Add to `~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "metmuseum": {
      "command": "node",
      "args": ["./dist/index.js"],
      "env": {}
    }
  }
}
```

Then restart the app and invoke tools like:

- Use `metmuseum` → `list-departments`
- Use `metmuseum` → `search-objects` with `{ "q": "Temple of Dendur", "hasImages": true, "max": 5 }`
- Use `metmuseum` → `get-object` with `{ "objectID": 543123 }`
