#!/usr/bin/env node
// Frozen citation and retrieval checks (tax-pilot.json, business-law.json): right text, right version, or an explicit
// refusal. They say nothing about legal or tax interpretation.
// Usage: node eval/citations.mjs                       cases against the index
//        node eval/citations.mjs --pdf [act-id ...]    also every indexed provision of these acts (default: all acts named in
//                                                      the cases) against the binding PDFs (downloads; needs pdftotext)
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { openDb } from '../src/db.mjs'
import { tools } from '../src/server.mjs'

const specs = ['tax-pilot', 'business-law'].map((name) => ({ name, ...JSON.parse(readFileSync(join(import.meta.dirname, `${name}.json`), 'utf8')) }))
const cases = specs.flatMap((s) => s.cases)
const db = openDb()
let failed = 0

// What is wrong with an answer; empty = passed.
function problems(c, t) {
    const answer = t[c.tool](c.args)
    const r = c.tool === 'cite' ? answer.citations[0] : answer
    const bad = []
    if (c.code) {
        if (r.code !== c.code) bad.push(`code ${r.code}, expected ${c.code}`)
        if (r.ok || r.text || r.provisions) bad.push('text returned with a refusal')
        return bad
    }
    if (c.versions) return answer.citations.flatMap((x, i) => (x.ok && x.version === c.versions[i] ? [] : [`${x.id}: ${x.code ?? x.version}, expected ${c.versions[i]}`]))
    if (c.tool === 'search_law') {
        const ids = r.results.map((x) => x.id), acts = r.results.map((x) => x.act)
        for (const id of c.hits ?? []) if (!ids.includes(id)) bad.push(`missing ${id}`)
        for (const a of c.hit_acts ?? []) if (!acts.includes(a)) bad.push(`missing act ${a}`)
        if (c.only && acts.some((a) => !c.only.includes(a))) bad.push('result outside the domain')
        if (c.only_version && r.results.some((x) => x.version !== c.only_version)) bad.push('result from another version')
        return bad
    }
    if (r.error) return [r.error]
    if (r.version !== c.version) bad.push(`version ${r.version}, expected ${c.version}`)
    if (!r.url || !r.binding_url || !r.citation) bad.push('source link or citation missing')
    const text = r.text ?? r.start ?? r.provisions.map((p) => p.text).join('\n')
    for (const s of c.contains) if (!text.includes(s)) bad.push(`text lacks "${s}"`)
    for (const s of c.excludes ?? []) if (text.includes(s)) bad.push(`text contains "${s}"`)
    for (const s of c.within ?? []) if (!r.within?.text.includes(s)) bad.push(`context lacks "${s}"`)
    for (const want of c.references ?? []) if (!r.references?.some((x) => x.id === want.id && x.status === want.status)) bad.push(`reference ${want.id} is not ${want.status}`)
    if (c.incomplete && !r.incomplete) bad.push('not marked incomplete')
    return bad
}

for (const spec of specs) {
    const t = tools(db, { today: () => spec.today })
    const before = failed
    for (const c of spec.cases) {
        const bad = problems(c, t)
        if (bad.length) failed += 1
        console.log(`${bad.length ? 'FAIL' : 'ok  '} ${c.id} (${c.topic})${bad.length ? `: ${bad.join('; ')}` : ''}`)
    }
    console.log(`${spec.name}: ${spec.cases.length - failed + before}/${spec.cases.length} passed`)
}

// Compares without white space, hyphens and table bars: the PDF breaks lines and words, the HTML does not.
const squeeze = (s) => s.replace(/[\s\-\u00ad–—|]+/g, '').replaceAll('²', '2').replaceAll('³', '3')
async function binding(v, dir) {
    const res = await fetch(v.binding_url, { signal: AbortSignal.timeout(120000) })
    if (!res.ok) throw new Error(`${res.status} ${v.binding_url}`)
    const file = join(dir, `${v.act}-${v.version}.pdf`)
    writeFileSync(file, Buffer.from(await res.arrayBuffer()))
    const { stdout } = await promisify(execFile)('pdftotext', ['-raw', file, '-'], { maxBuffer: 1 << 28 })
    return squeeze(stdout.split(/[\n\f]/).filter((l) => !/Zbierka zákonov Slovenskej|^Strana \d+/.test(l)).join('\n'))
}

if (process.argv.includes('--pdf')) {
    const dir = mkdtempSync(join(tmpdir(), 'pravo-pdf-'))
    const named = process.argv.slice(process.argv.indexOf('--pdf') + 1)
    const versions = tools(db).list_acts().filter((a) => a.id.startsWith('sk-') && (named.length ? named.includes(a.id) : JSON.stringify(cases).includes(a.id))).flatMap((a) => a.versions.map((v) => ({ ...v, act: a.id })))
    await Promise.all(versions.map(async (v) => {
        const pdf = await binding(v, dir)
        let windows = 0, split = 0
        const missing = new Map()
        // Overlapping 60-character windows. One cut in two by a page break or a wrapped table cell is found as two pieces.
        for (const p of db.prepare('SELECT id, text FROM version_provisions WHERE vid = ?').all(v.version_id)) {
            const x = squeeze(p.text)
            for (let k = 0; k === 0 || k <= x.length - 60; k += 30) {
                const w = x.slice(k, k + 60)
                windows += 1
                if (pdf.includes(w)) continue
                if ([...w].some((_, i) => i && pdf.includes(w.slice(0, i)) && pdf.includes(w.slice(i)))) split += 1
                else missing.set(p.id, [...(missing.get(p.id) ?? []), w])
            }
        }
        const n = [...missing.values()].flat().length
        const texts = cases.filter((c) => c.version === v.version && JSON.stringify(c.args).includes(v.act)).flatMap((c) => [...c.contains, ...(c.within ?? [])])
        const absent = texts.filter((s) => !pdf.includes(squeeze(s)))
        if (absent.length) failed += 1
        console.log(`${v.act} ${v.version}: ${windows} windows, ${windows - split - n} found, ${split} split by a page or cell break, ${n} not found; expected texts in PDF ${texts.length - absent.length}/${texts.length}`)
        for (const [id, ws] of missing) console.log(`   ${id}: ${ws.join(' / ')}`)
        for (const s of absent) console.log(`   expected text not in PDF: ${s}`)
    }))
}
process.exit(failed ? 1 : 0)
