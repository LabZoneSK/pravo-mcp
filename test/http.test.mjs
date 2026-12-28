import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { openDb, storeAct } from '../src/db.mjs'
import { createApp } from '../src/http.mjs'
import { DISCLAIMER, tools } from '../src/server.mjs'

const db = openDb(join(mkdtempSync(join(tmpdir(), 'pravo-')), 'h.db'))
const impl = tools(db, { today: () => '2026-06-01' })
const app = createApp(impl)
const post = (body, headers = {}, to = app) => to.request('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) })
const rpc = (method, params, id = 1) => ({ jsonrpc: '2.0', id, method, params })

test('health fails without an index and passes with one', async () => {
    assert.equal((await app.request('/health')).status, 503)
    storeAct(db, { id: 'sk-2000-1', title: 'Zákon', short: '1/2000', version: '2026-01-01', effective_from: '2026-01-01', effective_to: null, source_url: 'https://example.org', binding_url: 'https://example.org/pdf', dates: [] },
        Array.from({ length: 60 }, (_, i) => ({ id: `sk-2000-1:§${i + 1}`, label: `§ ${i + 1}`, title: '', text: 'Faktúra musí byť vyhotovená.' })))
    assert.equal((await app.request('/health')).status, 200)
})

test('requests get JSON, notifications 202, no stream to GET, no session', async () => {
    const init = await post(rpc('initialize', { protocolVersion: '2025-06-18' }))
    assert.equal(init.status, 200)
    assert.match(init.headers.get('content-type'), /application\/json/)
    assert.equal(init.headers.get('mcp-session-id'), null)
    assert.equal((await init.json()).result.protocolVersion, '2025-06-18')
    const note = await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, { 'mcp-protocol-version': '2025-06-18' })
    assert.equal(note.status, 202)
    assert.equal(await note.text(), '')
    assert.equal((await app.request('/mcp')).status, 405)
    const call = await (await post(rpc('tools/call', { name: 'search_law', arguments: { query: 'faktúra' } }))).json()
    const answer = JSON.parse(call.result.content[0].text)
    assert.equal(answer.disclaimer, DISCLAIMER)
    assert.equal(answer.results.length, 8)
})

test('versions: unknown one is answered with a supported one; a newer header gets 400 so the client falls back', async () => {
    assert.equal((await (await post(rpc('initialize', { protocolVersion: '2026-07-28' }))).json()).result.protocolVersion, '2025-11-25')
    assert.equal((await post(rpc('tools/list'), { 'mcp-protocol-version': '2026-07-28' })).status, 400)
})

test('bad input: broken JSON, non-messages, browser origins, oversized bodies, unbounded limits', async () => {
    assert.equal((await post('{')).status, 400)
    for (const body of ['null', '[]', '1', '{"id":1}']) assert.equal((await post(body)).status, 400, body)
    assert.equal((await post(rpc('ping'), { origin: 'https://evil.example' })).status, 403)
    assert.equal((await post(rpc('ping', { x: 'a'.repeat(70_000) }))).status, 413)
    assert.equal((await (await post(rpc('tools/call', { name: 'constructor' }))).json()).error.code, -32602)
    const all = await (await post(rpc('tools/call', { name: 'search_law', arguments: { query: 'faktúra', limit: -1 } }))).json()
    assert.equal(JSON.parse(all.result.content[0].text).results.length, 1)
})

test('with a token set, /mcp needs it and /health does not', async () => {
    const locked = createApp(impl, { token: 'secret-token' })
    assert.equal((await post(rpc('ping'), {}, locked)).status, 401)
    assert.equal((await post(rpc('ping'), { authorization: 'Bearer wrong' }, locked)).status, 401)
    assert.equal((await post(rpc('ping'), { authorization: 'Bearer secret-token' }, locked)).status, 200)
    assert.equal((await locked.request('/health')).status, 200)
})
