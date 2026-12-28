#!/usr/bin/env node
// Checks whether the official sources have a newer version than the local index: for EU acts the latest consolidated
// version and any amending act dated after it (Cellar SPARQL, no key), for Slovak acts the latest version on
// static.slov-lex.sk. Read-only; prints what is newer and exits 1, so it can run from cron or CI.
// Usage: node src/check.mjs
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { openDb, pickVersion, today, versionsOf } from './db.mjs'
import { versionList } from './slovlex.mjs'

const ACTS = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'acts.json'), 'utf8'))
const UA = { 'User-Agent': 'pravo-mcp (+https://github.com/LabZoneSK/pravo-mcp)' }
const SPARQL = 'https://publications.europa.eu/webapi/rdf/sparql'

async function sparql(query) {
    const res = await fetch(`${SPARQL}?${new URLSearchParams({ query })}`, { headers: { ...UA, Accept: 'application/sparql-results+json' }, signal: AbortSignal.timeout(60000) })
    if (!res.ok) throw new Error(`${res.status} SPARQL`)
    return (await res.json()).results.bindings.map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value])))
}

// Pure: base CELEX of the original act from a consolidated one ("02023R1230-20260727" -> "32023R1230").
export const baseCelex = (celex) => `3${celex.slice(1).split('-')[0]}`

// Pure: what is newer than the indexed version (dates as YYYY-MM-DD).
// Cellar also links other acts' consolidations (e.g. 02020L1828) to the act; keep only its own CELEX.
export function newer(version, consolidations, amendments, base = '') {
    const own = `0${base.slice(1)}-`
    const latest = consolidations.filter((c) => c.date && c.celex.startsWith(own)).sort((a, b) => b.date.localeCompare(a.date))[0]
    return [
        ...(latest && latest.date > version ? [`nové konsolidované znenie ${latest.celex} (${latest.date}), cellar ${latest.c.split('/').at(-1)}`] : []),
        ...amendments.filter((a) => a.date > version).map((a) => `zmena ${a.celex} z ${a.date} (konsolidácia môže meškať)`),
    ]
}

async function euAct(act) {
    const w = `?w cdm:resource_legal_id_celex "${baseCelex(act.celex)}"^^<http://www.w3.org/2001/XMLSchema#string> .`
    const pre = 'PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>'
    const cons = await sparql(`${pre} SELECT ?c ?celex ?date WHERE { ${w} ?c cdm:act_consolidated_consolidates_resource_legal ?w . ?c cdm:resource_legal_id_celex ?celex . OPTIONAL { ?c cdm:act_consolidated_date ?date } }`)
    const amend = await sparql(`${pre} SELECT ?celex ?date WHERE { ${w} ?a cdm:resource_legal_amends_resource_legal ?w . ?a cdm:resource_legal_id_celex ?celex . ?a cdm:work_date_document ?date }`)
    return newer(act.version, cons, amend, baseCelex(act.celex))
}

// Pure: indexed versions whose official bounds changed or that the official list no longer has. Unknown bounds are not news.
export function drift(indexed, official) {
    return indexed.filter((v) => v.effective_from).flatMap((v) => {
        const o = official.find((x) => x.version === v.version)
        if (!o) return [`verzia ${v.version} už nie je v oficiálnom zozname`]
        return o.from === v.effective_from && o.to === v.effective_to ? [] : [`verzia ${v.version} má nové obdobie účinnosti ${o.from} až ${o.to ?? '…'}`]
    })
}

async function skAct(act, indexed, versions) {
    const res = await fetch(`https://static.slov-lex.sk/static/SK/ZZ/${act.year}/${act.no}/`, { headers: UA, signal: AbortSignal.timeout(60000) })
    if (!res.ok) throw new Error(`${res.status} slov-lex`)
    const official = versionList(await res.text())
    if (!official.length) throw new Error('empty version list')
    const have = new Set(versions.map((v) => v.version))
    const future = official.filter((v) => v.from > today() && !have.has(v.version))
    if (future.length) console.log(`${act.id}: budúce verzie mimo indexu: ${future.map((v) => `${act.id}@${v.version}`).join(', ')} (npm run build -- <id@dátum>)`)
    const date = official.map((v) => v.from).filter((d) => d && d <= today()).sort().at(-1)
    return [...(date && indexed && date > indexed ? [`nová verzia na Slov-lex od ${date}`] : []), ...drift(versions, official)]
}

if (process.argv[1] === import.meta.filename) {
    const db = openDb()
    let found = 0
    for (const act of ACTS) {
        const indexed = pickVersion(db, act.id).row?.version
        let news
        try {
            news = act.kind === 'eu' ? await euAct(act) : await skAct(act, indexed, versionsOf(db, act.id).filter((v) => v.listed))
        } catch (err) {
            news = [`kontrola zlyhala: ${err.message}`]
        }
        found += news.length
        console.log(`${act.id} (index ${indexed ?? act.version ?? '?'}): ${news.length ? news.join('; ') : 'aktuálne'}`)
    }
    if (found) console.log('Aktualizujte acts.json (cellar, celex, version) a spustite npm run build; potom znova povinnosti.')
    process.exit(found ? 1 : 0)
}
