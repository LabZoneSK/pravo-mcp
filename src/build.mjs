#!/usr/bin/env node
// Builds data/pravo.db from official sources: EU acts as Formex 4 in Slovak from the Publications Office (Cellar,
// content negotiation, no key; reuse under Commission Decision 2011/833/EU), Slovak acts from static.slov-lex.sk
// (robots.txt allows all; legal texts are not subject to copyright, § 5 b) of Act 185/2015). eur-lex.europa.eu itself
// is never scraped. One request at a time with a pause.
// Usage: node src/build.mjs [act-id ...]
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDb, storeAct } from './db.mjs'
import { parseFormex } from './formex.mjs'
import { latestVersion, parseSlovlex } from './slovlex.mjs'

const ACTS = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'acts.json'), 'utf8'))
const UA = { 'User-Agent': 'pravo-mcp/0.1 (+https://github.com/LabZoneSK/pravo-mcp)' }
const pause = () => new Promise((r) => setTimeout(r, 1500))

async function get(url, headers = {}) {
    const res = await fetch(url, { headers: { ...UA, ...headers }, redirect: 'follow', signal: AbortSignal.timeout(120000) })
    if (!res.ok) throw new Error(`${res.status} ${url}`)
    return res
}

async function euAct(act) {
    const zip = Buffer.from(await (await get(`http://publications.europa.eu/resource/cellar/${act.cellar}`, { Accept: 'application/zip;mtype=fmx4', 'Accept-Language': 'slk' })).arrayBuffer())
    const dir = mkdtempSync(join(tmpdir(), 'pravo-'))
    writeFileSync(join(dir, 'a.zip'), zip)
    execFileSync('unzip', ['-q', '-o', join(dir, 'a.zip'), '-d', dir])
    const main = readdirSync(dir).filter((f) => f.endsWith('.xml') && !f.endsWith('.doc.xml')).sort()
    const xml = main.map((f) => readFileSync(join(dir, f), 'utf8')).join('\n')
    return { act, provisions: parseFormex(xml, act) }
}

async function skAct(act) {
    const base = `https://static.slov-lex.sk/static/SK/ZZ/${act.year}/${act.no}/`
    const v = latestVersion(await (await get(base)).text())
    if (!v) throw new Error(`no version for ${act.id}`)
    await pause()
    const html = await (await get(`${base}${v}.html`)).text()
    const version = `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6)}`
    const full = { ...act, version, url: `${base}${v}.html`, binding_url: `https://static.slov-lex.sk/pdf/SK/ZZ/${act.year}/${act.no}/ZZ_${act.year}_${act.no}_${v}.pdf` }
    return { act: full, provisions: parseSlovlex(html, full) }
}

async function main() {
    mkdirSync(join(import.meta.dirname, '..', 'data'), { recursive: true })
    const only = process.argv.slice(2)
    const db = openDb()
    for (const act of ACTS.filter((a) => !only.length || only.includes(a.id))) {
        const { act: a, provisions } = act.kind === 'eu' ? await euAct(act) : await skAct(act)
        if (!provisions.length) throw new Error(`${act.id}: no provisions parsed`)
        storeAct(db, a, provisions)
        console.error(`${a.id} ${a.version}: ${provisions.length} provisions`)
        await pause()
    }
}

if (process.argv[1] === import.meta.filename) await main()
