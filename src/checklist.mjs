#!/usr/bin/env node
// Document checklist for a machinery technical file: every requirement a document can satisfy, split verbatim from the
// law (no model), one row per lettered/numbered item. It is the denominator for the gap-report eval, in place of the
// model-extracted obligations, which miss the content lists (Annex IV A, V A, III 1.7.4.2). Output is a CSV the expert
// labels: covered | missing | not_applicable | not_checkable, plus a verbatim quote from the customer document.
// Usage: npm run -s checklist > eval/checklist-eu-2023-1230.csv
import { openDb, pickVersion } from './db.mjs'

const A = 'eu-2023-1230:'
// [provision ids (continued parts joined), document, mode]: list = one row per top-level a)/1. item; lines = one row per line.
export const SOURCES = [
    [['annexIV.A', 'annexIV.A.p2'], 'technická dokumentácia', 'list'],
    [['annexIII.B'], 'posúdenie rizík', 'list'],
    [['annexV.A'], 'EÚ vyhlásenie o zhode', 'list'],
    [['annexIII.1.7.4.1'], 'návod na použitie', 'list'],
    [['annexIII.1.7.4.2', 'annexIII.1.7.4.2.p2'], 'návod na použitie', 'list'],
    [['art10.par7'], 'návod na použitie', 'lines'],
    [['art10.par8'], 'návod na použitie', 'lines'],
    [['annexIII.1.7.3'], 'označenie (štítok)', 'lines'],
]

const next = (m) => String.fromCharCode(m.charCodeAt(0) + 1)
// Pure: items of a legal list: a), b), … if the text has them, else 1., 2., …. A marker starts an item only if it is the
// next one in sequence, so i) ii) under b) and continuation lines stay with the current item. Text before a) is dropped.
export function items(text) {
    const letters = /^a\)\s/m.test(text)
    const out = []
    for (const line of text.split('\n')) {
        const key = line.match(letters ? /^([a-z])\)\s/ : /^(\d+)\.\s/)?.[1]
        const want = !out.length ? (letters ? 'a' : '1') : letters ? next(out.at(-1).item) : String(Number(out.at(-1).item) + 1)
        if (key && key === want) out.push({ item: key, text: line })
        else if (out.length && !(letters && /^\d+\.\s/.test(line))) out.at(-1).text += `\n${line}`
        else if (out.length) out.push({ item: '', text: '' }) // a new numbered point ends the lettered list
    }
    return out.filter((r) => r.item)
}

export function checklist(db) {
    const vid = pickVersion(db, A.slice(0, -1)).row?.vid ?? ''
    const get = (id) => db.prepare('SELECT text FROM version_provisions WHERE vid = ? AND id = ?').get(vid, A + id)?.text
    return SOURCES.flatMap(([ids, doc, mode]) => {
        const missing = ids.filter((id) => !get(id))
        if (missing.length) throw new Error(`not in index: ${missing.join(', ')}`)
        const text = ids.map(get).join('\n')
        const rows = mode === 'list' ? items(text)
            : text.split('\n').filter((l) => !l.trim().endsWith(':')).map((l, i) => ({ item: String(i + 1), text: l }))
        return rows.map((r) => ({ id: `${A}${ids[0]}#${r.item}`, doc, requirement: r.text.trim() }))
    })
}

const csv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`

if (process.argv[1] === import.meta.filename) {
    const rows = checklist(openDb())
    console.log(['id', 'doc', 'requirement', 'expert_verdict', 'expert_quote'].join(','))
    for (const r of rows) console.log([r.id, r.doc, r.requirement, '', ''].map(csv).join(','))
    console.error(`${rows.length} requirements`)
}
