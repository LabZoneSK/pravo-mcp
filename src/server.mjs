#!/usr/bin/env node
// pravo-mcp: local, read-only MCP server (stdio) over EU and Slovak law for manufacturers. Answers come only from the
// local index built by src/build.mjs; every provision carries its id (e.g. eu-2024-1689:art4.par1), label and source
// link, and `cite` lets an assistant check its citations before it answers. Not legal advice.
import { createInterface } from 'node:readline'
import { actIds, isoDate, openDb, pickVersion, status, today, versionsOf } from './db.mjs'
import { segLabel } from './slovlex.mjs'
import { ROLE_NAMES, ROLES, squash } from './obligations.mjs'

export const DISCLAIMER = 'Nie je to právne poradenstvo ani daňové poradenstvo. Výstup je len informatívny a neoveril ho advokát ani daňový poradca. Konsolidované znenia sú informatívne; záväzné je znenie v Úradnom vestníku EÚ a v Zbierke zákonov SR (odkaz binding_url).'

// MCP SDK ToolAnnotations (tools/list). Each handler below only reads the local SQLite index: no writes,
// and no call to an external host. Ollama runs in the separate `npm run obligations` step, not in a tool.
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }

const AS_OF = { type: 'string', format: 'date', description: 'Nepovinný dátum RRRR-MM-DD: len znenie účinné v ten deň. Ak ho index nemá alebo ho nevie určiť, vráti chybu s kódom, nie iné znenie. Bez dátumu: najnovšie už účinné znenie v indexe.' }
const DOMAIN = { type: 'string', description: 'Nepovinná oblasť práva z poľa domains v list_acts (napr. dane); bez nej celý index.' }

const TOOLS = [
    { name: 'list_acts', title: 'Zoznam predpisov', description: 'Predpisy v indexe: názov, verzia (dátum konsolidácie), zdroj a kľúčové dátumy uplatňovania. Pole versions obsahuje všetky znenia v indexe vrátane minulých a budúcich (status).', inputSchema: { type: 'object', properties: { domain: DOMAIN, as_of: AS_OF } } },
    { name: 'search_law', title: 'Vyhľadávanie v predpisoch', description: 'Fulltextové vyhľadávanie v ustanoveniach (bez ohľadu na diakritiku). Vráti id, označenie (Čl./§, ods.), nadpis a úryvok. Slová kratšie ako 3 znaky sa ignorujú.',
        inputSchema: { type: 'object', properties: { query: { type: 'string' }, act: { type: 'string', description: 'id predpisu alebo version_id z list_acts (nepovinné)' }, limit: { type: 'integer', minimum: 1, maximum: 20 }, domain: DOMAIN, as_of: AS_OF }, required: ['query'] } },
    { name: 'get_provision', title: 'Znenie ustanovenia', description: 'Úplné znenie jedného ustanovenia podľa id (napr. eu-2024-1689:art4.par1, sk-2018-56:§2.ods1) so zdrojom. Pri slovenských predpisoch references: kam vedú odkazy v texte (status indexed, inak dôvod).',
        inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'id ustanovenia (aj s písmenom a bodom: sk-2024-279:§2.ods1.pismb) alebo presná citácia z poľa citation' }, as_of: AS_OF }, required: ['id'] } },
    { name: 'get_article', title: 'Článok alebo paragraf', description: 'Všetky odseky jedného článku alebo paragrafu (napr. eu-2023-1230:art10, sk-2018-56:§5).',
        inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'id ustanovenia alebo presná citácia z poľa citation' }, as_of: AS_OF }, required: ['id'] } },
    { name: 'applies_from', title: 'Dátumy uplatňovania', description: 'Od kedy sa čo uplatňuje: dátumy z ustanovení o účinnosti, s id ustanovenia ako zdrojom. Voliteľne len dátumy v danom roku.',
        inputSchema: { type: 'object', properties: { act: { type: 'string' }, year: { type: 'integer' } } } },
    { name: 'obligations_by_role', title: 'Povinnosti podľa roly', description: `Povinnosti podľa roly, vopred vyťažené lokálnym modelom; každá s doslovným úryvkom a id ustanovenia (overte cez get_provision). Roly: ${ROLES.join(', ')}.`,
        inputSchema: { type: 'object', properties: { role: { type: 'string', description: `jedna z: ${ROLES.join(', ')}` }, act: { type: 'string' }, query: { type: 'string', description: 'zúženie podľa slov v povinnosti alebo úryvku' }, limit: { type: 'integer', minimum: 1, maximum: 50 } }, required: ['role'] } },
    { name: 'cite', title: 'Overenie citácií', description: 'Overí citácie pred odpoveďou: pre každé id vráti, či existuje, jeho označenie a začiatok znenia. Necitujte id, ktoré tu neprejde. Pole citation určuje presné znenie a dá sa overiť aj po obnovení indexu.',
        inputSchema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' }, maxItems: 30 }, as_of: AS_OF }, required: ['ids'] } },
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

// Pure: query words without their endings ("notárska úschova" also stands for "notárskej úschovy").
// ponytail: drops two letters of words of 5 and more; a Slovak stemmer if vowel changes (dieťa, detí) matter
const stems = (q) => [...new Set((q.match(/[\p{L}\p{N}]{3,}/gu) ?? []).slice(0, 12).map((t) => fold(t.length < 5 ? t : t.slice(0, Math.max(4, t.length - 2)))))]

// Pure: the letter or point (anchor path) with the most distinct query words, the shortest one if equal; null without a match.
export function bestAnchor(text, anchors, query) {
    const terms = stems(query)
    const scored = Object.entries(anchors).map(([path, [from, to]]) => { const f = fold(text.slice(from, to)); return { path, from, to, n: terms.filter((t) => f.includes(t)).length } })
    return scored.filter((a) => a.n).sort((a, b) => b.n - a.n || (a.to - a.from) - (b.to - b.from))[0] ?? null
}

export function tools(db, { today: clock = today } = {}) {
    // Act id from "eu-2023-1230", "2023/1230", "(EÚ) 2023/1230", "56/2018 Z. z.": exact id, else same number pair.
    const ids = () => actIds(db)
    const nums = (s) => (String(s).match(/\d+/g) ?? []).map(Number).sort((a, b) => a - b).join()
    const actId = (input) => ids().find((id) => id === input) ?? ids().find((id) => nums(id) && nums(id) === nums(input))
    const badAct = (input) => ({ error: `Neznámy predpis „${input}“. Predpisy: ${ids().join(', ')}` })
    const badDate = (asOf) => (asOf === undefined || isoDate(asOf) ? null : { error: `Neplatný dátum as_of „${asOf}“; použite existujúci dátum RRRR-MM-DD.`, code: 'invalid_date' })

    const superseded = (v) => db.prepare('SELECT 1 FROM act_versions WHERE act = ? AND version = ? AND seq > ?').get(v.act, v.version, v.seq)
    const brief = (v) => ({ version_id: v.vid, version: v.version, effective_from: v.effective_from, effective_to: v.effective_to })
    const state = (v, asOf) => (superseded(v) ? 'superseded' : status(v, asOf ?? clock()))
    const REASON = {
        no_coverage: (act, d) => `${act}: index nemá znenie účinné k ${d}.`,
        unknown_bounds: (act, d) => `${act}: index nepozná obdobie účinnosti znenia, preto ho nemožno priradiť k ${d}. Konkrétne znenie si vyžiadajte cez version_id.`,
        ambiguous: (act, d) => `${act}: k ${d} vyhovuje viac znení; vyberte jedno cez version_id.`,
        version_mismatch: (act, d) => `${act}: požadované znenie nie je znenie účinné k ${d}.`,
        unknown_version: (act) => `${act}: požadované znenie nie je v indexe.`,
    }
    const fail = (code, act, asOf, versions = []) => ({ error: REASON[code](act, asOf ?? clock()), code, versions: versions.map(brief) })
    // One version of the act, or {error, code}. exact: "2026-05-30" or "2026-05-30+hash".
    const version = (act, exact, asOf) => {
        const picked = pickVersion(db, act, { asOf, now: clock() })
        if (exact === undefined) return picked.row ? picked : fail(picked.code, act, asOf, picked.versions)
        const row = db.prepare('SELECT * FROM act_versions WHERE act = ? AND (vid = ? OR version = ?) ORDER BY seq DESC').get(act, `${act}@${exact}`, exact)
        if (!row) return fail('unknown_version', act, asOf, versionsOf(db, act))
        if (asOf === undefined || picked.row?.vid === row.vid) return { row }
        return picked.row ? fail('version_mismatch', act, asOf, [picked.row]) : fail(picked.code, act, asOf, picked.versions)
    }
    // "sk-2018-56:§2.ods1" or the exact citation "sk-2018-56@2026-05-30+hash:§2.ods1" -> stable id and its version.
    const locate = (input, asOf) => {
        const [, act, exact, rest] = /^([^:@]+)(?:@([^:]+))?:(.+)$/s.exec(String(input ?? '')) ?? []
        if (!act || !ids().includes(act)) return { error: `Ustanovenie ${input} nie je v indexe. Použite search_law.`, code: 'unknown_act' }
        return { id: `${act}:${rest}`, ...version(act, exact, asOf) }
    }
    const src = (v, asOf) => {
        const expired = asOf === undefined && v.effective_to && status(v, clock()) === 'historical' && !superseded(v) && pickVersion(db, v.act, { now: clock() }).row?.vid === v.vid
        const unchecked = asOf !== undefined && v.checked_at && asOf > v.checked_at.slice(0, 10)
        return { act_name: v.short, ...brief(v), status: state(v, asOf), url: v.url, binding_url: v.binding_url, checked_at: v.checked_at, ...(asOf === undefined ? {} : { as_of: asOf }),
            ...(expired ? { warning: `Znenie bolo účinné do ${v.effective_to}; index treba obnoviť (npm run build).` } : {}),
            ...(unchecked ? { warning: `Zdroj bol naposledy overený ${v.checked_at.slice(0, 10)}; neskoršie zmeny index nepozná.` } : {}) }
    }
    const origin = (v) => ({ published: v.published, indexed_at: v.indexed_at, source_hash: v.source_hash, provenance: v.provenance, coverage: v.coverage, unsupported: JSON.parse(v.unsupported) })
    const citation = (v, id) => `${v.vid}${id.slice(v.act.length)}`
    // A provision, or a letter/point inside one ("…§2.ods1.pisma.bod1"): its exact text plus, in within, the whole provision.
    const one = (vid, id) => {
        const get = (x) => db.prepare('SELECT id, label, title, text, anchors, refs FROM version_provisions WHERE vid = ? AND id = ?').get(vid, x)
        for (let at = id.length; at > 0; at = id.lastIndexOf('.', at - 1)) {
            const p = get(id.slice(0, at))
            if (!p) continue
            const { anchors, refs: json, ...whole } = p
            const refs = JSON.parse(json ?? '[]')
            if (at === id.length) return { ...whole, refs }
            const path = id.slice(at + 1)
            const span = Object.entries(JSON.parse(anchors ?? '{}')).find(([k]) => k === path)?.[1]
            return span && { id, label: `${p.label}${segLabel(path)}`, title: p.title, text: p.text.slice(...span), refs: refs.filter((r) => `${r.at}.`.startsWith(`${path}.`)), within: { id: p.id, label: p.label, text: p.text } }
        }
    }
    const parts = (vid, id) => db.prepare("SELECT id, label, title, text, refs FROM version_provisions WHERE vid = ? AND id LIKE ? ESCAPE '\\' ORDER BY rowid").all(vid, `${id.replace(/[%_\\]/g, '\\$&')}.%`)
        .map((p) => ({ ...p, refs: JSON.parse(p.refs ?? '[]') }))
    // An annex whose page has only a part of it (a heading) and the rest as a PDF.
    const incomplete = (v, id) => { const gap = JSON.parse(v.unsupported).find((u) => u.id === id); return gap ? { incomplete: gap } : {} }
    // Where a link in the text leads: the same version for the same act; for another act the version of the same date.
    // Text of a past or future version read without as_of gives no date to choose by, so it says so.
    const reference = (r, v, asOf) => {
        const { at, ...ref } = r
        if (!ref.id) return { ...ref, status: 'unresolved' }
        const { url, ...known } = ref
        const act = ref.id.split(':')[0]
        if (!ids().includes(act)) return { ...ref, status: 'act_not_indexed' }
        if (act !== v.act && asOf === undefined && (superseded(v) || pickVersion(db, v.act, { now: clock() }).row?.vid !== v.vid)) return { ...known, status: 'date_needed' }
        const { row, code } = act === v.act ? { row: v } : version(act, undefined, asOf)
        if (!row) return { ...known, status: code }
        if (act === ref.id) return { ...known, status: 'indexed', version_id: row.vid }
        const p = one(row.vid, ref.id)
        if (!p && !parts(row.vid, ref.id).length) return { ...ref, status: JSON.parse(row.unsupported).some((u) => u.id === ref.id) ? 'unsupported' : 'not_in_version', version_id: row.vid }
        return { ...known, status: 'indexed', citation: citation(row, ref.id), ...(p && ref.id.includes(':pozn') ? { note: p.text } : {}) }
    }
    const withRefs = ({ refs, ...p }, v, asOf) => ({ ...p, ...(refs.length ? { references: refs.map((r) => reference(r, v, asOf)) } : {}) })
    // The provision is not in this version: say so, and name the versions that have it.
    const absent = (id, v) => {
        const gaps = JSON.parse(v.unsupported).filter((u) => u.id === id)
        if (gaps.length) return { error: `${gaps[0].label} nie je v indexe ako text (${gaps[0].reason}); čítajte ${gaps[0].url}`, code: 'unsupported', version_id: v.vid, unsupported: gaps }
        const others = db.prepare("SELECT DISTINCT v.* FROM version_provisions p JOIN act_versions v ON v.vid = p.vid WHERE p.id = ? OR p.id LIKE ? ESCAPE '\\' ORDER BY v.version, v.seq").all(id, `${id.replace(/[%_\\]/g, '\\$&')}.%`)
        return { error: `Ustanovenie ${id} nie je v indexe v znení ${v.version}. Použite search_law.`, code: 'not_in_version', version_id: v.vid, ...(others.length ? { in_versions: others.map(brief) } : {}) }
    }
    const domainsOf = (id) => JSON.parse(versionsOf(db, id).at(-1).domains)
    const inDomain = (id, domain) => domain === undefined || domainsOf(id).some((d) => fold(d) === fold(String(domain)))
    const badDomain = (domain) => (ids().some((id) => inDomain(id, domain)) ? null : { error: `Neznáma oblasť „${domain}“. Oblasti: ${[...new Set(ids().flatMap(domainsOf))].join(', ')}`, code: 'unknown_domain' })
    return {
        list_acts: ({ as_of: asOf, domain } = {}) => badDate(asOf) ?? (domain === undefined ? null : badDomain(domain)) ?? ids().filter((id) => inDomain(id, domain)).map((id) => {
            const versions = versionsOf(db, id)
            const { row, ...why } = version(id, undefined, asOf)
            const { act_name, ...s } = row ? src(row, asOf) : {}
            return { id, title: (row ?? versions.at(-1)).title, domains: domainsOf(id), unsupported: JSON.parse((row ?? versions.at(-1)).unsupported), ...(row ? { ...s, dates: JSON.parse(row.dates) } : { error: why.error, code: why.code, as_of: asOf }),
                versions: versions.map((v) => ({ ...brief(v), status: state(v, asOf), checked_at: v.checked_at, url: v.url, binding_url: v.binding_url, ...origin(v) })) }
        }),
        search_law: ({ query, act: input, limit = 8, as_of: asOf, domain }) => {
            if (badDate(asOf)) return badDate(asOf)
            const [name, exact] = String(input ?? '').split('@')
            const act = input && actId(name)
            if (input && !act) return badAct(input)
            if (domain !== undefined && badDomain(domain)) return badDomain(domain)
            if (act && !inDomain(act, domain)) return { error: `${act} nepatrí do oblasti „${domain}“ (${domainsOf(act).join(', ')}).`, code: 'act_not_in_domain' }
            const q = ftsQuery(query ?? '')
            if (!q) return { results: [], note: 'Zadajte aspoň jedno slovo s 3 a viac znakmi.' }
            const picked = (act ? [act] : ids().filter((id) => inDomain(id, domain))).map((id) => ({ id, ...version(id, exact, asOf) }))
            if (act && picked[0].error) return { ...picked[0], id: undefined }
            const rows = new Map(picked.filter((p) => p.row).map((p) => [p.row.vid, p.row]))
            const unavailable = picked.filter((p) => p.error).map(({ id, ...why }) => ({ act: id, ...why }))
            // bm25 weighs words over all indexed versions, so history can shift the order of results, never which version they come from.
            // Provisions with every query word (in any ending) go first: bm25 alone buries long subsections, which is where the exceptions are listed.
            // Words that name the act ("daň z pridanej hodnoty") need not be repeated in the provision: the act itself just says "daň".
            const all = (words) => words.map((s) => `"${s}"`).join(' AND ')
            const words = stems(query)
            const first = [...rows.values()].map((v) => {
                const name = fold(v.title ?? ''), rest = words.filter((s) => !name.includes(s))
                return { vid: v.vid, match: all(words.length - rest.length >= 2 && rest.length ? rest : words) }
            })
            const hits = db.prepare(`SELECT p.id, p.vid, p.label, p.title, p.text, p.anchors FROM version_fts JOIN version_provisions p ON p.rowid = version_fts.rowid
                WHERE version_fts MATCH ? AND p.vid IN (${[...rows].map(() => '?')}) ORDER BY p.id LIKE '%:pozn%', (${first.map(() => '(p.vid = ? AND version_fts.rowid IN (SELECT rowid FROM version_fts WHERE version_fts MATCH ?))').join(' OR ') || 'p.vid IS NULL'}) DESC, bm25(version_fts), p.rowid LIMIT ?`).all(q, ...rows.keys(), ...first.flatMap((f) => [f.vid, f.match]), Math.min(20, Math.max(1, limit)))
            // Sections the index does not hold as text, for the acts found: the answer may be there.
            const gaps = [...new Set(hits.map((h) => h.vid))].map((vid) => ({ act: rows.get(vid).act, unsupported: JSON.parse(rows.get(vid).unsupported) })).filter((g) => g.unsupported.length)
            return { ...(asOf === undefined ? {} : { as_of: asOf }), results: hits.map(({ text, vid, anchors, ...r }) => {
                const v = rows.get(vid)
                const best = anchors && bestAnchor(text, JSON.parse(anchors), query)
                const lead = best && text.slice(0, Math.min(...Object.values(JSON.parse(anchors)).map(([from]) => from))).trim()
                return { id: r.id, act: v.act, label: r.label, title: r.title, citation: citation(v, r.id), ...(best ? { match: `${r.id}.${best.path}` } : {}),
                    snippet: best ? `${snippet(lead, query, 160)} … ${snippet(text.slice(best.from, best.to), query)}` : snippet(text, query), ...src(v, asOf) }
            }), ...(unavailable.length ? { unavailable } : {}), ...(gaps.length ? { coverage_gaps: gaps } : {}) }
        },
        get_provision: ({ id: input, as_of: asOf }) => {
            if (badDate(asOf)) return badDate(asOf)
            const { id, row, ...why } = locate(input, asOf)
            if (!row) return why
            const r = one(row.vid, id)
            if (r) return { ...withRefs(r, row, asOf), act: row.act, citation: citation(row, id), ...incomplete(row, id), ...src(row, asOf), ...origin(row) }
            const kids = parts(row.vid, id).slice(0, 30).map((x) => x.id)
            return kids.length ? { error: `${id} sa delí na časti; celé cez get_article, alebo jednotlivo: ${kids.join(', ')}` } : absent(id, row)
        },
        get_article: ({ id: input, as_of: asOf }) => {
            if (badDate(asOf)) return badDate(asOf)
            const { id, row, ...why } = locate(input, asOf)
            if (!row) return why
            const provisions = [one(row.vid, id), ...parts(row.vid, id)].filter(Boolean)
            return provisions.length ? { id, citation: citation(row, id), provisions: provisions.map((p) => withRefs(p, row, asOf)), ...incomplete(row, id), ...src(row, asOf), ...origin(row) } : absent(id, row)
        },
        applies_from: ({ act: input, year } = {}) => {
            const act = input && actId(input)
            if (input && !act) return badAct(input)
            const acts = ids().filter((id) => !act || id === act).map((id) => pickVersion(db, id, { now: clock() }).row).filter(Boolean)
            return { dates: acts.flatMap((a) => JSON.parse(a.dates).map((d) => ({ act: a.act, short: a.short, ...d })))
                .filter((d) => !year || d.date.startsWith(String(year))).sort((x, y) => x.date.localeCompare(y.date)) }
        },
        obligations_by_role: ({ role: input, act: actIn, query, limit = 25 }) => {
            const act = actIn && actId(actIn)
            if (actIn && !act) return badAct(actIn)
            const role = resolveRole(input)
            if (!role) return { error: `Neznáma rola „${input}“. Roly: ${ROLES.map((r) => `${r} (${ROLE_NAMES[r]})`).join('; ')}` }
            if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'obligations'").get()) return { error: 'Povinnosti ešte nie sú vyťažené: spustite npm run obligations (lokálny Ollama).' }
            const terms = (query?.match(/[\p{L}\p{N}]{3,}/gu) ?? []).map(fold)
            const rows = new Map(ids().filter((id) => !act || id === act).map((id) => [id, pickVersion(db, id, { now: clock() }).row]))
            // Duties were extracted from the text current at that time: show only those the current text still states.
            const all = db.prepare(`SELECT provision_id AS id, act, duty, quote FROM obligations WHERE role = ? ${act ? 'AND act = ?' : ''} ORDER BY rowid`).all(...[role, ...(act ? [act] : [])])
                .map((o) => ({ ...o, p: rows.get(o.act) && one(rows.get(o.act).vid, o.id) }))
            // Quotes from a v0.2.0 index lack footnote numbers: "služba) " instead of "služba1) ".
            const states = (text, quote) => [text, text.replace(/\d+[a-z]*\)/g, ')')].some((t) => squash(t).includes(squash(quote)))
            const valid = all.filter((o) => o.p && states(o.p.text, o.quote))
            const found = valid.map(({ p, ...o }) => ({ ...o, label: p.label, title: p.title }))
                .filter((r) => !terms.length || terms.some((t) => fold(`${r.duty} ${r.quote} ${r.title}`).includes(t)))
            const done = db.prepare(`SELECT count(*) c FROM obligations_done ${act ? 'WHERE provision_id LIKE ?' : ''}`).get(...(act ? [`${act}:%`] : [])).c
            return { role: ROLE_NAMES[role], provisions_read: done, ...(all.length > valid.length ? { outdated: all.length - valid.length } : {}),
                obligations: found.slice(0, Math.min(50, Math.max(1, limit))).map((r) => ({ ...r, ...src(rows.get(r.act)) })) }
        },
        cite: ({ ids: inputs = [], as_of: asOf }) => badDate(asOf) ?? { citations: inputs.slice(0, 30).map((input) => {
            const { id, row, ...why } = locate(input, asOf)
            if (!row) return { id: input, ok: false, ...why }
            const r = one(row.vid, id)
            if (r) return { id: input, ok: true, label: r.label, start: r.text.slice(0, 200), citation: citation(row, id), ...incomplete(row, id), ...src(row, asOf) }
            const kids = parts(row.vid, id)
            return kids.length ? { id: input, ok: true, label: kids[0].label.replace(/\s+(ods\.|bod|písm\.|\().*$/, ''), parts: kids.length, citation: citation(row, id), ...src(row, asOf) } : { id: input, ok: false, ...absent(id, row) }
        }) },
    }
}

// Newest first. Revision 2026-07-28 dropped initialize; its clients fall back to these.
export const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

// One JSON-RPC message -> response (null for notifications).
export async function handle(msg, impl) {
    const reply = (result) => ({ jsonrpc: '2.0', id: msg.id, result })
    if (msg.method === 'initialize') return reply({ protocolVersion: PROTOCOLS.includes(msg.params?.protocolVersion) ? msg.params.protocolVersion : PROTOCOLS[0], capabilities: { tools: {} },
        serverInfo: { name: 'pravo-mcp', version: '0.2.0' }, instructions: `Odpovedajte len z výsledkov nástrojov a citujte id ustanovení; pred odpoveďou ich overte nástrojom cite. ${DISCLAIMER} Toto upozornenie vždy uveďte v odpovedi používateľovi.` })
    if (msg.method === 'tools/list') return reply({ tools: TOOLS })
    if (msg.method === 'ping') return reply({})
    if (msg.method === 'tools/call') {
        const fn = Object.hasOwn(impl, msg.params?.name ?? '') && impl[msg.params.name]
        if (!fn) return { jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: `unknown tool ${msg.params?.name}` } }
        try {
            return reply({ content: [{ type: 'text', text: JSON.stringify({ disclaimer: DISCLAIMER, ...fn(msg.params.arguments ?? {}) }, null, 1) }] })
        } catch (err) {
            return reply({ content: [{ type: 'text', text: `Chyba: ${err.message}\n${DISCLAIMER}` }], isError: true })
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
