import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { refresh } from '../src/build.mjs'
import { openDb, storeAct } from '../src/db.mjs'
import { schema } from '../src/obligations.mjs'
import { tools } from '../src/server.mjs'
import { parseSlovlex, parseSlovlexPage } from '../src/slovlex.mjs'

const d = (id, body, cls = 'x') => `<div class="${cls}" id="${id}">${body}</div>\n`
const note = (n) => `<a class="citacnyOdkazJednoduchy" title="Odkaz" href="#poznamky.poznamka-${n}"><sup>${n}</sup>)</a>`
// Synthetic text in the shapes found on static.slov-lex.sk (595/2003, 279/2024, 56/2018).
const PAGE = `<html><div id="wrapper">menu</div><div id="predpis">${d('predpis.nadpis', 'o dani')}
<div id="predpis.clanok-1">${d('predpis.clanok-1.oznacenie', 'Čl. I')}
<div id="paragraf-1">${d('paragraf-1.oznacenie', '§ 1')}${d('paragraf-1.nadpis', 'Základ dane')}
<div id="paragraf-1.odsek-1">${d('paragraf-1.odsek-1.oznacenie', '(1)')}${d('paragraf-1.odsek-1.text', `Daňovník upraví podľa písm. a) predpisu, <div class="citacnyOdkazJednoduchy" id="paragraf-1.odsek-1.text#55-4"></div>${note('80b')} ak spĺňa podmienku`)}
<div id="paragraf-1.odsek-1.pismeno-a">${d('paragraf-1.odsek-1.pismeno-a.oznacenie', 'a)')}${d('paragraf-1.odsek-1.pismeno-a.text', 'plochu do 50 m<sup>2</sup> okrem')}
<div id="paragraf-1.odsek-1.pismeno-a.bod-1">${d('paragraf-1.odsek-1.pismeno-a.bod-1.oznacenie', '1.')}${d('paragraf-1.odsek-1.pismeno-a.bod-1.text', 'garáže,')}</div></div>
<div id="paragraf-1.odsek-1.pismeno-ba">${d('paragraf-1.odsek-1.pismeno-ba.oznacenie', 'ba)')}${d('paragraf-1.odsek-1.pismeno-ba.text', 'sumu &lt; 10 %.')}</div></div>
<div id="paragraf-1.odsek-2">${d('paragraf-1.odsek-2.oznacenie', '(2)')}${d('paragraf-1.odsek-2.text', 'Doba odpisovania')}${d('paragraf-1.odsek-2.text2', '<table><tbody><tr><td>Skupina</td><td>Doba</td></tr><tr><td>1</td>\n<td>4 roky</td></tr></tbody></table>', 'text2')}</div></div>
<div id="predpis.clanok-1.skupinaParagrafov-prechodne">${d('predpis.clanok-1.skupinaParagrafov-prechodne.oznacenie', 'Prechodné ustanovenia účinné od 1. januára 2026')}
<div id="paragraf-1~1">${d('paragraf-1~1.oznacenie', '§ 1')}${d('paragraf-1~1.odsek-1.text', 'Použije sa prvýkrát po 31. decembri 2025.')}</div></div></div>
<div id="predpis.clanok-3">${d('predpis.clanok-3.oznacenie', 'Čl. III')}${d('predpis.clanok-3.odsek-1.text', 'Tento zákon nadobúda účinnosť 1. januára 2025.')}
<div id="predpis.clanok-3.bod~1">${d('predpis.clanok-3.bod~1.text', 'Poznámka znie:')}${d('predpis.clanok-3.bod~1.text2', d('predpis.clanok-3.bod~1.text2.citat.poznamka.text', '„<sup>90ad</sup>) Zákon.“.'))}</div>
<div id="predpis.clanok-3.bod-7">${d('predpis.clanok-3.bod-7.text', '§ 1 znie:')}${d('predpis.clanok-3.bod-7.text2.citat', d('paragraf-1~2', d('paragraf-1~2.oznacenie', '„§ 1') + d('paragraf-1~2.odsek-1.text', 'Cudzí text.“.')))}</div></div></div>
<div id="prilohy"><div id="prilohy.priloha-priloha_c_1">${d('prilohy.priloha-priloha_c_1.oznacenie', 'Príloha č. 1 k zákonu č. 1/2020 Z. z.')}${d('prilohy.priloha-priloha_c_1.text', '<a class="predpis-pdf-priloha" href="../../../../../pdf/prilohy/a.pdf" title="x">Prevziať prílohu</a><br>')}</div>
<div id="prilohy.priloha-priloha_c_2">${d('prilohy.priloha-priloha_c_2.oznacenie', 'Príloha č. 2 k zákonu')}${d('prilohy.priloha-priloha_c_2.op-zoznam.oznacenie', 'Zoznam')}${d('prilohy.priloha-priloha_c_2.op-zoznam.op-bod_1.text', 'Smernica X.')}</div></div>
<div id="poznamky">${d('poznamky.poznamka-80b.oznacenie', '80b)')}${d('poznamky.poznamka-80b.text', '<a href="x">§ 27</a> zákona č. 431/2002 Z. z.')}${d('poznamky.poznamka-79.text', 'Zvyšok po zrušenom texte.')}</div>
<div class="footer">päta</div></html>`
const SRC = 'https://static.slov-lex.sk/static/SK/ZZ/2020/1/20260101.html'
const parsed = () => parseSlovlexPage(PAGE, { id: 'sk-t', url: SRC })
const by = () => Object.fromEntries(parsed().provisions.map((p) => [p.id, p]))

test('Slov-lex: nested reference divs do not cut the text; footnote markers and superscripts stay', () => {
    assert.equal(by()['sk-t:§1.ods1'].text, 'Daňovník upraví podľa písm. a) predpisu, 80b) ak spĺňa podmienku\na) plochu do 50 m² okrem\n1. garáže,\nba) sumu < 10 %.')
})

test('Slov-lex: tables, a second § with the same number, group heading as title', () => {
    const p = by()
    assert.equal(p['sk-t:§1.ods2'].text, 'Doba odpisovania\nSkupina | Doba\n1 | 4 roky')
    assert.equal(p['sk-t:§1~1.ods1'].text, 'Použije sa prvýkrát po 31. decembri 2025.')
    assert.equal(p['sk-t:§1~1.ods1'].title, 'Prechodné ustanovenia účinné od 1. januára 2026')
    assert.equal(p['sk-t:§1.ods2'].title, 'Základ dane')
})

test('Slov-lex: articles, footnotes and annexes; an annex that is only a PDF is reported, not invented', () => {
    const p = by()
    assert.deepEqual([p['sk-t:cl3.ods1'].label, p['sk-t:cl3.ods1'].text], ['Čl. III ods. 1', 'Tento zákon nadobúda účinnosť 1. januára 2025.'])
    assert.equal(p['sk-t:cl3.bod~1'].text, 'Poznámka znie: „90ad) Zákon.“.')
    assert.equal(p['sk-t:cl3.bod7'].text, '§ 1 znie: „§ 1 Cudzí text.“.', 'a quoted § of another act belongs to the amending point')
    assert.equal(p['sk-t:§1~2.ods1'], undefined)
    assert.deepEqual([p['sk-t:pozn80b'].label, p['sk-t:pozn80b'].text], ['Poznámka pod čiarou 80b)', '§ 27 zákona č. 431/2002 Z. z.'])
    assert.equal(p['sk-t:priloha2'].text, 'Zoznam\nSmernica X.')
    assert.equal(p['sk-t:pozn79'], undefined, 'a footnote no text refers to is not in the binding PDF')
    assert.equal(p['sk-t:priloha1'], undefined)
    assert.deepEqual(parsed().unsupported, [{ id: 'sk-t:priloha1', label: 'Príloha č. 1', reason: 'len v PDF', url: 'https://static.slov-lex.sk/pdf/prilohy/a.pdf' }])
    const all = parsed().provisions.map((x) => x.text).join(' ')
    assert.doesNotMatch(all, /menu|päta|Prevziať/)
})

test('Slov-lex: letter and point anchors are exact slices', () => {
    const p = by()['sk-t:§1.ods1']
    const cut = Object.fromEntries(Object.entries(p.anchors).map(([k, [a, b]]) => [k, p.text.slice(a, b)]))
    assert.deepEqual(cut, { pisma: 'a) plochu do 50 m² okrem\n1. garáže,', 'pisma.bod1': '1. garáže,', pismba: 'ba) sumu < 10 %.' })
})

const act = (id, domains, extra = {}) => ({ id, title: id, short: id, version: '2026-01-01', effective_from: '2026-01-01', url: SRC, domains, ...extra })
function index() {
    const db = openDb(join(mkdtempSync(join(tmpdir(), 'pravo-')), 's.db'))
    const { provisions, unsupported } = parsed()
    storeAct(db, act('sk-t', ['dane', 'platobné služby'], { unsupported }), provisions)
    storeAct(db, act('sk-v', ['strojové zariadenia']), [{ id: 'sk-v:§1', label: '§ 1', title: '', text: 'Výrobca upraví podmienku stroja.' }])
    return db
}
const T = (db) => tools(db, { today: () => '2026-06-01' })

test('get and cite by letter: exact text plus the whole paragraph it belongs to', () => {
    const t = T(index())
    const r = t.get_provision({ id: 'sk-t:§1.ods1.pisma.bod1', as_of: '2026-02-01' })
    assert.deepEqual([r.text, r.label, r.within.id], ['1. garáže,', '§ 1 ods. 1 písm. a) bod 1', 'sk-t:§1.ods1'])
    assert.match(r.within.text, /^Daňovník upraví/)
    const [ok, bad] = t.cite({ ids: [r.citation, 'sk-t:§1.ods1.pismz'] }).citations
    assert.deepEqual([ok.ok, ok.start, bad.ok, bad.code], [true, '1. garáže,', false, 'not_in_version'])
    assert.equal(t.get_article({ id: 'sk-t:§1.ods1.pismba' }).provisions[0].text, 'ba) sumu < 10 %.')
})

test('an unsupported annex answers with its PDF link and is listed as a gap next to search results', () => {
    const t = T(index())
    const r = t.get_provision({ id: 'sk-t:priloha1' })
    assert.deepEqual([r.code, r.unsupported[0].url], ['unsupported', 'https://static.slov-lex.sk/pdf/prilohy/a.pdf'])
    assert.deepEqual([t.cite({ ids: ['sk-t:priloha1'] }).citations[0].ok, t.get_article({ id: 'sk-t:priloha1' }).code], [false, 'unsupported'])
    assert.equal(t.search_law({ query: 'garáže' }).coverage_gaps[0].unsupported[0].id, 'sk-t:priloha1')
    assert.equal(t.search_law({ query: 'stroja' }).coverage_gaps, undefined)
})

test('domains: optional filter, combined with act; default searches everything; footnotes rank last', () => {
    const t = T(index())
    const acts = (r) => [...new Set(r.results.map((x) => x.act))].sort()
    assert.deepEqual(acts(t.search_law({ query: 'upraví podmienku' })), ['sk-t', 'sk-v'])
    assert.deepEqual(acts(t.search_law({ query: 'upraví podmienku', domain: 'DANE' })), ['sk-t'])
    assert.deepEqual(acts(t.search_law({ query: 'upraví podmienku', domain: 'platobne sluzby', act: 'sk-t' })), ['sk-t'])
    assert.equal(t.search_law({ query: 'upraví', domain: 'dane', act: 'sk-v' }).code, 'act_not_in_domain')
    assert.match(t.search_law({ query: 'upraví', domain: 'mzdy' }).error, /dane.*strojové zariadenia/)
    assert.deepEqual(t.list_acts({ domain: 'dane' }).map((a) => [a.id, a.domains]), [['sk-t', ['dane', 'platobné služby']]])
    assert.equal(t.list_acts({ domain: 'mzdy' }).code, 'unknown_domain')
    assert.equal(t.list_acts().length, 2)
    assert.equal(t.search_law({ query: 'zákona 431 daňovník' }).results.at(-1).id, 'sk-t:pozn80b')
})

test('obligations extracted before footnote markers were kept still match', () => {
    const db = index()
    schema(db)
    db.prepare("INSERT INTO obligations (provision_id, act, role, duty, quote) VALUES ('sk-t:§1.ods1', 'sk-t', 'vyrobca', 'x', 'podľa písm. a) predpisu, ) ak spĺňa')").run()
    assert.equal(T(db).obligations_by_role({ role: 'vyrobca' }).obligations.length, 1)
})

test('index format 2 gets the new columns and keeps its content', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'pravo-')), 'v2.db')
    const db = new DatabaseSync(path)
    db.exec(`CREATE TABLE act_versions (vid TEXT PRIMARY KEY, seq INTEGER NOT NULL, act TEXT NOT NULL, version TEXT NOT NULL, title TEXT, short TEXT,
    effective_from TEXT, effective_to TEXT, published TEXT, url TEXT, binding_url TEXT, dates TEXT NOT NULL, source_hash TEXT, content_hash TEXT NOT NULL,
    provenance TEXT, coverage TEXT, listed INTEGER NOT NULL DEFAULT 1, indexed_at TEXT NOT NULL, checked_at TEXT);
CREATE TABLE version_provisions (rowid INTEGER PRIMARY KEY, vid TEXT NOT NULL REFERENCES act_versions(vid), id TEXT NOT NULL, label TEXT, title TEXT, text TEXT NOT NULL, UNIQUE (vid, id));
INSERT INTO act_versions (vid, seq, act, version, dates, content_hash, indexed_at) VALUES ('sk-a@2026-01-01+x', 1, 'sk-a', '2026-01-01', '[]', 'x', 'now');
INSERT INTO version_provisions (vid, id, label, title, text) VALUES ('sk-a@2026-01-01+x', 'sk-a:§1', '§ 1', '', 'Text.'); PRAGMA user_version = 2`)
    db.close()
    const t = T(openDb(path))
    assert.equal(t.get_provision({ id: 'sk-a:§1' }).text, 'Text.')
    assert.deepEqual(t.list_acts()[0].domains, [])
})

test('manifest: every act has a domain, tax acts list bounded versions; build indexes them', async () => {
    const acts = JSON.parse(readFileSync(new URL('../acts.json', import.meta.url)))
    assert.ok(acts.every((a) => a.domains.length))
    assert.deepEqual(acts.filter((a) => a.domains.includes('dane')).map((a) => a.id), ['sk-2003-595', 'sk-2024-279', 'sk-2004-222', 'sk-2009-563'])
    assert.ok(acts.filter((a) => /^sk-(1991-513|2004-222|2002-431|2009-563)$/.test(a.id)).every((a) => a.versions.length >= 3))
    const row = (v, from, to) => `<tr data-iri="/SK/ZZ/2020/1/${v}" data-ucinnostod="${from}" data-ucinnostdo="${to}">`
    const page = (from) => PAGE.replace('<html>', `<html><td class="title">Dátum účinnosti od:</td><td class="value">${from}</td>`)
    const pages = { '': row('20260101', '2026-01-01', '2026-12-31') + row('20270101', '2027-01-01', ''), '20260101.html': page('01.01.2026'), '20270101.html': page('01.01.2027') }
    const db = openDb(join(mkdtempSync(join(tmpdir(), 'pravo-')), 'm.db'))
    await refresh(db, { id: 'sk-2020-1', kind: 'sk', year: 2020, no: 1, title: 'Z', short: 'Z', domains: ['dane'], versions: ['2027-01-01'] },
        { today: '2026-06-01', pause: async () => {}, get: async (url) => ({ text: async () => pages[url.split('/2020/1/')[1]] }) })
    const [a] = T(db).list_acts()
    assert.deepEqual([a.versions.map((v) => v.status), a.domains, a.unsupported.length], [['effective', 'future'], ['dane'], 1])
})

test('search: a long provision that holds every query word is not buried; the matching letter is named with its lead-in', () => {
    const db = openDb(join(mkdtempSync(join(tmpdir(), 'pravo-')), 'l.db'))
    const lead = 'Predmetom dane nie je', a = `a) ${'iná operácia vykonaná podľa predpisu, '.repeat(150)}`.trim(), b = 'b) platba kartou okrem výberu hotovosti.'
    const text = `${lead}\n${a}\n${b}`
    const at = (s) => [text.indexOf(s), text.indexOf(s) + s.length]
    storeAct(db, act('sk-t', ['dane']), [{ id: 'sk-t:§4', label: '§ 4', title: '', text, anchors: { pisma: at(a), pismb: at(b) } },
        ...Array.from({ length: 12 }, (_, i) => ({ id: `sk-t:§${i + 10}`, label: `§ ${i + 10}`, title: '', text: `Platba dane číslo ${i}.` }))])
    const [r] = T(db).search_law({ query: 'platba kartou hotovosti', limit: 3 }).results
    assert.deepEqual([r.id, r.match], ['sk-t:§4', 'sk-t:§4.pismb'])
    assert.equal(r.snippet, `${lead} … ${b}`)
    assert.equal(T(db).get_provision({ id: r.match }).text, b)
    assert.equal(T(db).search_law({ query: 'dane výberom', limit: 3 }).results[0]?.match, 'sk-t:§4.pismb', 'other word endings')
})
