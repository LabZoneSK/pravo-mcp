#!/usr/bin/env node
// The same server over MCP Streamable HTTP: POST /mcp, one JSON answer per request, no sessions.
// Env: HOST (default 127.0.0.1), PORT (3000), PRAVO_TOKEN (optional: then /mcp needs Authorization: Bearer <token>).
import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { bearerAuth } from 'hono/bearer-auth'
import { bodyLimit } from 'hono/body-limit'
import { openDb } from './db.mjs'
import { handle, PROTOCOLS, tools } from './server.mjs'

export function createApp(impl, { token } = {}) {
    const app = new Hono()
    const refuse = (c, status, message, code = -32600) => c.json({ jsonrpc: '2.0', id: null, error: { code, message } }, status)
    app.get('/health', (c) => {
        const acts = impl.list_acts().length
        return c.json({ ok: acts > 0, acts }, acts ? 200 : 503)
    })
    // MCP clients are not web pages; refusing every browser origin rules out DNS rebinding.
    app.use('/mcp', (c, next) => (c.req.header('origin') ? refuse(c, 403, 'origin not allowed') : next()))
    if (token) app.use('/mcp', bearerAuth({ token }))
    app.use('/mcp', bodyLimit({ maxSize: 64 * 1024, onError: (c) => refuse(c, 413, 'request too large') }))
    // ponytail: no rate limit; queries take tens of ms on one thread. Add one at the proxy if the public endpoint gets abused.
    app.post('/mcp', async (c) => {
        // Clients of 2026-07-28 and later fall back to initialize on a plain 400.
        const version = c.req.header('mcp-protocol-version')
        if (version && !PROTOCOLS.includes(version)) return refuse(c, 400, `unsupported protocol version; supported: ${PROTOCOLS.join(', ')}`)
        let msg
        try { msg = await c.req.json() } catch { return refuse(c, 400, 'invalid JSON', -32700) }
        if (typeof msg?.method !== 'string') return refuse(c, 400, 'expected one JSON-RPC request or notification')
        if (msg.id === undefined) return c.body(null, 202)
        return c.json(await handle(msg, impl))
    })
    app.all('/mcp', (c) => c.body(null, 405, { Allow: 'POST' }))
    return app
}

if (process.argv[1] === import.meta.filename) {
    const { HOST = '127.0.0.1', PORT = 3000, PRAVO_TOKEN: token } = process.env
    const server = serve({ fetch: createApp(tools(openDb()), { token }).fetch, hostname: HOST, port: Number(PORT) }, (i) => console.log(`pravo-mcp: http://${HOST}:${i.port}/mcp${token ? ' (token)' : ''}`))
    process.on('SIGTERM', () => server.close(() => process.exit(0)))
}
