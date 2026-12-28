#!/usr/bin/env node
// Builds data/pravo.db from official sources: EU acts as Formex 4 in Slovak from the Publications Office (Cellar,
// content negotiation, no key; reuse under Commission Decision 2011/833/EU), Slovak acts from static.slov-lex.sk
// (robots.txt allows all; legal texts are not subject to copyright, § 5 b) of Act 185/2015). eur-lex.europa.eu itself
// is never scraped. One request at a time with a pause.
// Usage: node src/build.mjs [act-id | act-id@YYYY-MM-DD ...]   (@: also index that version from the official list)
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isoDate, openDb, storeVersions, today } from './db.mjs'
import { parseFormex } from './formex.mjs'
import { pageMeta, parseSlovlexPage, versionList } from './slovlex.mjs'

const ACTS = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'acts.json'), 'utf8'))
const UA = { 'User-Agent': 'pravo-mcp/0.1 (+https://github.com/LabZoneSK/pravo-mcp)' }
const pause = () => new Promise((r) => setTimeout(r, 1500))

async function get(url, headers = {}) {
    const res = await fetch(url, { headers: { ...UA, ...headers }, redirect: 'follow', signal: AbortSignal.timeout(120000) })
    if (!res.ok) throw new Error(`${res.status} ${url}`)
    return res
}

async function euAct(act, { get }) {
    const zip = Buffer.from(await (await get(`http://publications.europa.eu/resource/cellar/${act.cellar}`, { Accept: 'application/zip;mtype=fmx4', 'Accept-Language': 'slk' })).arrayBuffer())
    const dir = mkdtempSync(join(tmpdir(), 'pravo-'))
    writeFileSync(join(dir, 'a.zip'), zip)
    execFileSync('unzip', ['-q', '-o', join(dir, 'a.zip'), '-d', dir])
    const main = readdirSync(dir).filter((f) => f.endsWith('.xml') && !f.endsWith('.doc.xml')).sort()
    const xml = main.map((f) => readFileSync(join(dir, f), 'utf8')).join('\n')
    return { act: { ...act, source_hash: sha(xml), provenance: 'Cellar, Formex 4', coverage: 'Konsolidované znenie; dátum konsolidácie nedokazuje účinnosť ani uplatňovanie (pozri applies_from).' }, provisions: parseFormex(xml, act) }
}

const sha = (data) => createHash('sha256').update(data).digest('hex')

// versions (here and in acts.json): dates (YYYY-MM-DD) from the official list to index besides the one effective today.
async function skAct(act, { get, pause, versions = [], today }) {
    const base = `https://static.slov-lex.sk/static/SK/ZZ/${act.year}/${act.no}/`
    const official = versionList(await (await get(base)).text())
    const current = official.filter((v) => v.from && v.from <= today).sort((a, b) => a.from.localeCompare(b.from)).at(-1)
    if (!current) throw new Error(`${act.id}: no effective version on the official list`)
    const items = []
    for (const version of [...new Set([...(act.versions ?? []), ...versions, current.version])].sort()) {
        const v = official.find((x) => x.version === version)
        if (!v) throw new Error(`${act.id}: ${version} is not on the official list (${official.map((x) => x.version).join(', ')})`)
        await pause()
        const file = version.replaceAll('-', '')
        const url = `${base}${file}.html`
        const html = await (await get(url)).text()
        const meta = pageMeta(html)
        if (!meta.complete) throw new Error(`${url}: truncated page`)
        if (meta.from !== v.from) throw new Error(`${url}: page says effective from ${meta.from}, the list says ${v.from}`)
        const full = { ...act, version, effective_from: v.from, effective_to: v.to, published: meta.published, source_hash: sha(html), url,
            binding_url: `https://static.slov-lex.sk/pdf/SK/ZZ/${act.year}/${act.no}/ZZ_${act.year}_${act.no}_${file}.pdf`,
            provenance: 'static.slov-lex.sk, HTML', coverage: 'Paragrafy, články, prílohy a poznámky pod čiarou z HTML; časti, ktoré sú len v PDF, vymenúva unsupported. Úvodná veta, názvy častí a podpisy nie sú v indexe.' }
        const { provisions, unsupported } = parseSlovlexPage(html, full)
        items.push({ act: { ...full, unsupported }, provisions })
    }
    return { items, official }
}

// Downloads and parses everything first, then stores it in one transaction: any failure leaves the index as it was.
export async function refresh(db, act, options = {}) {
    const o = { get, pause, today: today(), ...options }
    if (act.kind === 'eu' && o.versions?.length) throw new Error(`${act.id}: explicit versions are supported for Slov-lex acts only`)
    const { items, official } = act.kind === 'eu' ? { items: [await euAct(act, o)] } : await skAct(act, o)
    storeVersions(db, items, official)
    return items
}

async function main() {
    mkdirSync(join(import.meta.dirname, '..', 'data'), { recursive: true })
    const wanted = new Map()
    for (const arg of process.argv.slice(2)) {
        const [id, version] = arg.split('@')
        if (!ACTS.some((a) => a.id === id) || (version !== undefined && !isoDate(version))) throw new Error(`unknown act or date: ${arg}`)
        wanted.set(id, [...(wanted.get(id) ?? []), ...(version ? [version] : [])])
    }
    const db = openDb()
    for (const act of ACTS.filter((a) => !wanted.size || wanted.has(a.id))) {
        try {
            for (const { act: a, provisions } of await refresh(db, act, { versions: wanted.get(act.id) })) console.error(`${a.id} ${a.version}: ${provisions.length} provisions`)
        } catch (err) {
            console.error(`${act.id}: FAILED, previous index kept: ${err.message}`)
            process.exitCode = 1
        }
        await pause()
    }
}

if (process.argv[1] === import.meta.filename) await main()
