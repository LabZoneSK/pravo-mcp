#!/usr/bin/env node
// pravo-mcp: local, read-only MCP server (stdio) over EU and Slovak law for manufacturers. Answers come only from the
// local index built by src/build.mjs; every provision carries its id (e.g. eu-2024-1689:art4.par1), label and source
// link, and `cite` lets an assistant check its citations before it answers. Not legal advice.
import { createInterface } from 'node:readline'
import { openDb } from './db.mjs'
import { ROLE_NAMES, ROLES } from './obligations.mjs'

export const DISCLAIMER = 'Nie je to právne poradenstvo. Konsolidované znenia sú informatívne; záväzné je znenie v Úradnom vestníku EÚ a v Zbierke zákonov SR (odkaz binding_url).'

// MCP SDK ToolAnnotations (tools/list). Each handler below only reads the local SQLite index: no writes,
// and no call to an external host. Ollama runs in the separate `npm run obligations` step, not in a tool.
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }

const TOOLS = [
    { name: 'list_acts', title: 'Zoznam predpisov', description: 'Predpisy v indexe: názov, verzia (dátum konsolidácie), zdroj a kľúčové dátumy uplatňovania.', inputSchema: { type: 'object', properties: {} } },
    { name: 'search_law', title: 'Vyhľadávanie v predpisoch', description: 'Fulltextové vyhľadávanie v ustanoveniach (bez ohľadu na diakritiku). Vráti id, označenie (Čl./§, ods.), nadpis a úryvok. Slová kratšie ako 3 znaky sa ignorujú.',
        inputSchema: { type: 'object', properties: { query: { type: 'string' }, act: { type: 'string', description: 'id predpisu z list_acts (nepovinné)' }, limit: { type: 'integer', minimum: 1, maximum: 20 } }, required: ['query'] } },
    { name: 'get_provision', title: 'Znenie ustanovenia', description: 'Úplné znenie jedného ustanovenia podľa id (napr. eu-2024-1689:art4.par1, sk-2018-56:§2.ods1) so zdrojom.',
        inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
    { name: 'get_article', title: 'Článok alebo paragraf', description: 'Všetky odseky jedného článku alebo paragrafu (napr. eu-2023-1230:art10, sk-2018-56:§5).',
        inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
    { name: 'applies_from', title: 'Dátumy uplatňovania', description: 'Od kedy sa čo uplatňuje: dátumy z ustanovení o účinnosti, s id ustanovenia ako zdrojom. Voliteľne len dátumy v danom roku.',
        inputSchema: { type: 'object', properties: { act: { type: 'string' }, year: { type: 'integer' } } } },
    { name: 'obligations_by_role', title: 'Povinnosti podľa roly', description: `Povinnosti podľa roly, vopred vyťažené lokálnym modelom; každá s doslovným úryvkom a id ustanovenia (overte cez get_provision). Roly: ${ROLES.join(', ')}.`,
        inputSchema: { type: 'object', properties: { role: { type: 'string', description: `jedna z: ${ROLES.join(', ')}` }, act: { type: 'string' }, query: { type: 'string', description: 'zúženie podľa slov v povinnosti alebo úryvku' }, limit: { type: 'integer', minimum: 1, maximum: 50 } }, required: ['role'] } },
    { name: 'cite', title: 'Overenie citácií', description: 'Overí citácie pred odpoveďou: pre každé id vráti, či existuje, jeho označenie a začiatok znenia. Necitujte id, ktoré tu neprejde.',
        inputSchema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' }, maxItems: 30 } }, required: ['ids'] } },
].map((tool) => ({ ...tool, annotations: { title: tool.title, ...READ_ONLY } }))

const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
// Pure: about 240 characters of whole words around the first query term (diacritics-insensitive), no markers.
export function snippet(text, query, width = 240) {
    const terms = (query.match(/[\p{L}\p{N}]{3,}/gu) ?? []).map(fold)
    const f = fold(text)
    const at = Math.max(0, Math.min(...terms.map((t) => f.indexOf(t)).filter((i) => i >= 0), text.length))
    let from = Math.max(0, at - width / 3), to = Math.min(text.length, from + width)
    while (from > 0 && /\S/.test(text[from - 1])) from -= 1
    while (to < text.length && /\S/.test(text[to])) to += 1
    return `${from > 0 ? '… ' : ''}${text.slice(from, to).replace(/\s+/g, ' ').trim()}${to < text.length ? ' …' : ''}`
}

// Pure: role id from free input ("výrobca", "Poskytovateľ", "provider"), or null.
const ALIASES = { manufacturer: 'vyrobca', importer: 'dovozca', provider: 'poskytovatel_ai', deployer: 'nasadzujuci_subjekt', authority: 'organ', notified: 'notifikovana_osoba', representative: 'splnomocneny_zastupca', operator: 'hospodarsky_subjekt' }
export function resolveRole(input) {
    const n = fold(input ?? '').replace(/[^a-z]+/g, '_').replace(/^_|_$/g, '')
    if (!n) return null
    return ROLES.find((r) => r === n) ?? ALIASES[n.split('_')[0]] ?? ROLES.find((r) => r.startsWith(n.slice(0, 6)) || fold(ROLE_NAMES[r]).startsWith(n.replace(/_/g, ' '))) ?? null
}

// Pure-ish: FTS5 query from free text (each term >= 3 chars quoted; OR, ranked by bm25).
export const ftsQuery = (q) => (q.match(/[\p{L}\p{N}]{3,}/gu) ?? []).slice(0, 12).map((t) => `"${t}"`).join(' OR ')

export function tools(db) {
    const actRow = (id) => db.prepare('SELECT * FROM acts WHERE id = ?').get(id)
    // Act id from "eu-2023-1230", "2023/1230", "(EÚ) 2023/1230", "56/2018 Z. z.": exact id, else same number pair.
    const ids = () => db.prepare('SELECT id FROM acts ORDER BY id').all().map((a) => a.id)
    const nums = (s) => (String(s).match(/\d+/g) ?? []).map(Number).sort((a, b) => a - b).join()
    const actId = (input) => ids().find((id) => id === input) ?? ids().find((id) => nums(id) && nums(id) === nums(input))
    const badAct = (input) => ({ error: `Neznámy predpis „${input}“. Predpisy: ${ids().join(', ')}` })
    const src = (r) => { const a = actRow(r.act); return { act_name: a?.short, version: a?.version, url: a?.url, binding_url: a?.binding_url } }
    return {
        list_acts: () => db.prepare('SELECT id, title, version, url, binding_url, dates FROM acts ORDER BY id').all().map((a) => ({ ...a, dates: JSON.parse(a.dates) })),
        search_law: ({ query, act: input, limit = 8 }) => {
            const act = input && actId(input)
            if (input && !act) return badAct(input)
            const q = ftsQuery(query ?? '')
            if (!q) return { results: [], note: 'Zadajte aspoň jedno slovo s 3 a viac znakmi.' }
            const rows = db.prepare(`SELECT p.id, p.act, p.label, p.title, p.text
                FROM provisions_fts JOIN provisions p ON p.id = provisions_fts.id WHERE provisions_fts MATCH ? ${act ? 'AND p.act = ?' : ''}
                ORDER BY bm25(provisions_fts) LIMIT ?`).all(...[q, ...(act ? [act] : []), Math.min(20, Math.max(1, limit))])
            return { results: rows.map(({ text, ...r }) => ({ ...r, snippet: snippet(text, query), ...src(r) })) }
        },
        get_provision: ({ id }) => {
            const r = db.prepare('SELECT * FROM provisions WHERE id = ?').get(id)
            if (r) return { ...r, ...src(r) }
            const parts = db.prepare("SELECT id FROM provisions WHERE id LIKE ? ESCAPE '\\' ORDER BY rowid LIMIT 30").all(`${(id ?? '').replace(/[%_\\]/g, '\\$&')}.%`).map((x) => x.id)
            return { error: parts.length ? `${id} sa delí na časti; celé cez get_article, alebo jednotlivo: ${parts.join(', ')}` : `Ustanovenie ${id} nie je v indexe. Použite search_law.` }
        },
        get_article: ({ id }) => {
            const rows = db.prepare("SELECT * FROM provisions WHERE id = ? OR id LIKE ? ESCAPE '\\' ORDER BY rowid").all(id, `${id.replace(/[%_\\]/g, '\\$&')}.%`)
            return rows.length ? { id, provisions: rows.map((r) => ({ id: r.id, label: r.label, title: r.title, text: r.text })), ...src(rows[0]) } : { error: `${id} nie je v indexe.` }
        },
        applies_from: ({ act: input, year } = {}) => {
            const act = input && actId(input)
            if (input && !act) return badAct(input)
            const acts = db.prepare('SELECT id, short, dates FROM acts').all().filter((a) => !act || a.id === act)
            return { dates: acts.flatMap((a) => JSON.parse(a.dates).map((d) => ({ act: a.id, short: a.short, ...d })))
                .filter((d) => !year || d.date.startsWith(String(year))).sort((x, y) => x.date.localeCompare(y.date)) }
        },
        obligations_by_role: ({ role: input, act: actIn, query, limit = 25 }) => {
            const act = actIn && actId(actIn)
            if (actIn && !act) return badAct(actIn)
            const role = resolveRole(input)
            if (!role) return { error: `Neznáma rola „${input}“. Roly: ${ROLES.map((r) => `${r} (${ROLE_NAMES[r]})`).join('; ')}` }
            if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'obligations'").get()) return { error: 'Povinnosti ešte nie sú vyťažené: spustite npm run obligations (lokálny Ollama).' }
            const terms = (query?.match(/[\p{L}\p{N}]{3,}/gu) ?? []).map(fold)
            const rows = db.prepare(`SELECT o.provision_id AS id, o.act, o.duty, o.quote, p.label, p.title FROM obligations o JOIN provisions p ON p.id = o.provision_id
                WHERE o.role = ? ${act ? 'AND o.act = ?' : ''} ORDER BY o.rowid`).all(...[role, ...(act ? [act] : [])])
                .filter((r) => !terms.length || terms.some((t) => fold(`${r.duty} ${r.quote} ${r.title}`).includes(t)))
            const done = db.prepare(`SELECT count(*) c FROM obligations_done ${act ? 'WHERE provision_id LIKE ?' : ''}`).get(...(act ? [`${act}:%`] : [])).c
            return { role: ROLE_NAMES[role], provisions_read: done, obligations: rows.slice(0, Math.min(50, limit)).map((r) => ({ ...r, ...src(r) })) }
        },
        cite: ({ ids = [] }) => ({ citations: ids.slice(0, 30).map((id) => {
            const r = db.prepare('SELECT id, act, label, text FROM provisions WHERE id = ?').get(id)
            if (r) return { id, ok: true, label: r.label, start: r.text.slice(0, 200), ...src(r) }
            const kids = db.prepare("SELECT id, act, label FROM provisions WHERE id LIKE ? ESCAPE '\\' ORDER BY rowid").all(`${id.replace(/[%_\\]/g, '\\$&')}.%`)
            return kids.length ? { id, ok: true, label: kids[0].label.replace(/\s+(ods\.|bod|písm\.|\().*$/, ''), parts: kids.length, ...src(kids[0]) } : { id, ok: false }
        }) }),
    }
}

// One JSON-RPC message -> response (null for notifications).
export async function handle(msg, impl) {
    const reply = (result) => ({ jsonrpc: '2.0', id: msg.id, result })
    if (msg.method === 'initialize') return reply({ protocolVersion: msg.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} },
        serverInfo: { name: 'pravo-mcp', version: '0.2.0' }, instructions: `Odpovedajte len z výsledkov nástrojov a citujte id ustanovení; pred odpoveďou ich overte nástrojom cite. ${DISCLAIMER}` })
    if (msg.method === 'tools/list') return reply({ tools: TOOLS })
    if (msg.method === 'ping') return reply({})
    if (msg.method === 'tools/call') {
        const fn = impl[msg.params?.name]
        if (!fn) return { jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: `unknown tool ${msg.params?.name}` } }
        try {
            return reply({ content: [{ type: 'text', text: JSON.stringify({ ...fn(msg.params.arguments ?? {}), disclaimer: DISCLAIMER }, null, 1) }] })
        } catch (err) {
            return reply({ content: [{ type: 'text', text: `Chyba: ${err.message}` }], isError: true })
        }
    }
    if (msg.id === undefined) return null
    return { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `method not found: ${msg.method}` } }
}

if (process.argv[1] === import.meta.filename) {
    const impl = tools(openDb())
    createInterface({ input: process.stdin }).on('line', async (line) => {
        let msg
        try { msg = JSON.parse(line) } catch { return }
        const res = await handle(msg, impl)
        if (res) process.stdout.write(`${JSON.stringify(res)}\n`)
    })
}
