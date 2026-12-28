import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openDb, storeAct } from '../src/db.mjs'
import { handle, tools } from '../src/server.mjs'
import { parseSlovlexPage } from '../src/slovlex.mjs'

const d = (id, body) => `<div id="${id}">${body}</div>\n`
const a = (href, text) => `<a class="citacnyOdkazJednoduchy" href="${href}">${text}</a>`
// Synthetic text, link shapes from static.slov-lex.sk.
const PAGE = `<div id="predpis"><div id="predpis.clanok-1">${d('predpis.clanok-1.oznacenie', 'Čl. I')}<div id="predpis.clanok-1.cast-prva">${d('predpis.clanok-1.cast-prva.oznacenie', 'PRVÁ ČASŤ')}${d('predpis.clanok-1.cast-prva.nadpis', 'ZÁKLADNÉ USTANOVENIA')}
<div id="paragraf-1"><div id="paragraf-1.odsek-1">${d('paragraf-1.odsek-1.text', `Podľa ${a('#paragraf-2.odsek-1.pismeno-a', '§ 2 písm. a)')} a predpisu${a('#poznamky.poznamka-1', '<sup>1</sup>)')} platí`)}
<div id="paragraf-1.odsek-1.pismeno-a">${d('paragraf-1.odsek-1.pismeno-a.oznacenie', 'a)')}${d('paragraf-1.odsek-1.pismeno-a.text', `${a('../../../../SK/ZZ/2020/2/#paragraf-5.odsek-1', '§ 5 ods. 1')} zákona, ${a('../../../../SK/ZZ/1964/40/', 'Občiansky zákonník')},`)}</div>
<div id="paragraf-1.odsek-1.pismeno-b">${d('paragraf-1.odsek-1.pismeno-b.oznacenie', 'b)')}${d('paragraf-1.odsek-1.pismeno-b.text', `${a('../../../../SK/ZZ/2020/2/#paragraf-99', '§ 99')}, ${a('#predpis.clanok-1.cast-prva', 'prvá časť')}, ${a('#prilohy.priloha-priloha_c_7.oznacenie', 'príloha č. 7')}.`)}</div></div></div>
<div id="paragraf-2"><div id="paragraf-2.odsek-1">${d('paragraf-2.odsek-1.pismeno-a.oznacenie', 'a)')}${d('paragraf-2.odsek-1.pismeno-a.text', 'cieľ.')}</div></div></div></div></div>
<div id="prilohy">${d('prilohy.priloha-priloha_c_7.oznacenie', 'Príloha č. 7 k zákonu')}${d('prilohy.priloha-priloha_c_7.text', `ZOZNAM TOVAROV <a class="predpis-pdf-priloha" href="../../../../../pdf/prilohy/x.pdf">Prevziať</a>`)}</div>
<div id="poznamky">${d('poznamky.poznamka-1.text', 'Zákon X.')}</div>`
const meta = (id, version, from, to, extra) => ({ id, title: id, short: id, version, effective_from: from, effective_to: to, url: `https://static.slov-lex.sk/static/SK/ZZ/2020/1/${version}.html`, domains: ['dane'], ...extra })
const other = (text) => [{ id: 'sk-2020-2:§5.ods1', label: '§ 5 ods. 1', title: '', text }]
function index() {
    const db = openDb(join(mkdtempSync(join(tmpdir(), 'pravo-')), 'r.db'))
    const { provisions, unsupported } = parseSlovlexPage(PAGE, { id: 'sk-2020-1', url: 'https://static.slov-lex.sk/static/SK/ZZ/2020/1/20260101.html' })
    storeAct(db, meta('sk-2020-1', '2025-01-01', '2025-01-01', null, { unsupported }), provisions)
    storeAct(db, meta('sk-2020-2', '2026-01-01', '2026-01-01', '2026-12-31'), other('staré'))
    storeAct(db, meta('sk-2020-2', '2027-01-01', '2027-01-01', null), other('nové'))
    return db
}
const T = (db) => tools(db, { today: () => '2026-06-01' })
const refs = (r) => Object.fromEntries(r.references.map((x) => [x.text, x]))

test('references follow the official links: own act, footnote, other act, act outside the index, unresolvable', () => {
    const r = refs(T(index()).get_provision({ id: 'sk-2020-1:§1.ods1' }))
    assert.deepEqual([r['§ 2 písm. a)'].id, r['§ 2 písm. a)'].status], ['sk-2020-1:§2.ods1.pisma', 'indexed'])
    assert.deepEqual([r['1)'].id, r['1)'].note], ['sk-2020-1:pozn1', 'Zákon X.'])
    assert.equal(r['§ 5 ods. 1'].status, 'indexed')
    assert.deepEqual([r['Občiansky zákonník'].id, r['Občiansky zákonník'].status, r['Občiansky zákonník'].url], ['sk-1964-40', 'act_not_indexed', 'https://static.slov-lex.sk/static/SK/ZZ/1964/40/'])
    assert.equal(r['§ 99'].status, 'not_in_version')
    assert.deepEqual([r['prvá časť'].status, r['prvá časť'].id], ['unresolved', undefined])
    assert.equal(r['príloha č. 7'].id, 'sk-2020-1:priloha7')
})

test('references to another act use the version of the same date, or say that a date is needed', () => {
    const t = T(index())
    const at = (as_of) => refs(t.get_provision({ id: 'sk-2020-1:§1.ods1', as_of }))['§ 5 ods. 1']
    assert.match(at('2026-06-01').citation, /^sk-2020-2@2026-01-01\+/)
    assert.match(at('2027-06-01').citation, /^sk-2020-2@2027-01-01\+/)
    assert.deepEqual([at('2025-06-01').status, at('2025-06-01').citation], ['no_coverage', undefined])
    const db = index()
    storeAct(db, meta('sk-2020-1', '2026-03-01', '2026-03-01', null), [{ id: 'sk-2020-1:§1', label: '§ 1', title: '', text: 'x' }])
    db.exec("UPDATE act_versions SET effective_to = '2026-02-28' WHERE act = 'sk-2020-1' AND version = '2025-01-01'")
    const old = refs(T(db).get_provision({ id: 'sk-2020-1@2025-01-01:§1.ods1' }))
    assert.deepEqual([old['§ 5 ods. 1'].status, old['§ 5 ods. 1'].citation], ['date_needed', undefined])
    assert.equal(old['§ 2 písm. a)'].status, 'indexed')
})

test('a letter lists only its own references; get_article lists them per provision', () => {
    const t = T(index())
    assert.deepEqual(t.get_provision({ id: 'sk-2020-1:§1.ods1.pismb' }).references.map((r) => r.text), ['§ 99', 'prvá časť', 'príloha č. 7'])
    assert.equal(t.get_article({ id: 'sk-2020-1:§1' }).provisions[0].references.length, 7)
    assert.equal(t.get_provision({ id: 'sk-2020-2:§5.ods1' }).references, undefined)
})

test('an annex that is a heading plus a PDF is marked incomplete; part headings are not a provision', () => {
    const t = T(index())
    const r = t.get_provision({ id: 'sk-2020-1:priloha7' })
    assert.deepEqual([r.text, r.incomplete.url], ['ZOZNAM TOVAROV', 'https://static.slov-lex.sk/pdf/prilohy/x.pdf'])
    assert.equal(t.cite({ ids: ['sk-2020-1:priloha7'] }).citations[0].incomplete.reason, 'len v PDF')
    assert.equal(t.cite({ ids: ['sk-2020-1:cl1'] }).citations[0].ok, false)
})

test('every response says it is informal, unreviewed by a lawyer or tax adviser, and not legal advice', async () => {
    const t = T(index())
    const call = async (name, args) => (await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, t)).result.content[0].text
    const calls = [['list_acts', {}], ['search_law', { query: 'platí' }], ['get_provision', { id: 'sk-2020-1:§1.ods1' }], ['get_provision', { id: 'nie' }], ['get_article', { id: 'sk-2020-1:§1' }],
        ['applies_from', {}], ['obligations_by_role', { role: 'x' }], ['cite', { ids: ['x'] }], ['cite', { ids: 5 }]]
    for (const [name, args] of calls) assert.match(await call(name, args), /Nie je to právne poradenstvo ani daňové poradenstvo.*informatívny.*neoveril.*advokát.*daňový poradca/s, name)
    const { result } = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize' }, t)
    assert.match(result.instructions, /neoveril.*uveďte v odpovedi/s)
})

test('search: words that name the act count as found in it; an act outside the index has its own code', () => {
    const db = openDb(join(mkdtempSync(join(tmpdir(), 'pravo-')), 'n.db'))
    const p = (act, n, text) => ({ id: `${act}:§${n}`, label: `§ ${n}`, title: '', text })
    storeAct(db, meta('sk-2004-222', '2026-01-01', '2026-01-01', null, { title: 'Zákon o dani z pridanej hodnoty' }), [p('sk-2004-222', 49, `Platiteľ môže odpočítať daň. ${'Ďalšie podmienky ustanovuje predpis. '.repeat(20)}`), p('sk-2004-222', 1, 'Predmet úpravy.')])
    storeAct(db, meta('sk-2003-595', '2026-01-01', '2026-01-01', null, { title: 'Zákon o dani z príjmov' }), Array.from({ length: 9 }, (_, i) => p('sk-2003-595', i, 'Daň z pridanej hodnoty nie je výdavkom.')))
    const t = T(db)
    assert.equal(t.search_law({ query: 'odpočítať daň z pridanej hodnoty', limit: 3 }).results[0].id, 'sk-2004-222:§49')
    assert.equal(t.cite({ ids: ['sk-1964-40:§1'] }).citations[0].code, 'unknown_act')
    assert.equal(t.get_provision({ id: 'sk-1964-40:§1' }).code, 'unknown_act')
})
