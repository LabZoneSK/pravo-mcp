import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { refresh } from '../src/build.mjs'
import { drift } from '../src/check.mjs'
import { isoDate, openDb, storeAct, storeVersions } from '../src/db.mjs'
import { schema } from '../src/obligations.mjs'
import { handle, tools } from '../src/server.mjs'
import { pageMeta, versionList } from '../src/slovlex.mjs'

const TODAY = '2026-06-15'
const tmp = () => join(mkdtempSync(join(tmpdir(), 'pravo-')), 'v.db')
const p = (id, text) => ({ id: `sk-t:§${id}`, label: `§ ${id}`, title: 'Nadpis', text })
const act = (version, from, to, extra = {}) => ({ id: 'sk-t', title: 'Zákon T', short: 'T', version, effective_from: from, effective_to: to, url: `https://u/${version}`, binding_url: `https://pdf/${version}`, ...extra })
const OLD = [p('1.ods1', 'Sadzba je alfa percent.'), p('1.ods2', 'Zrušený odsek omega.'), p('2', 'Nezmenené znenie.')]
const NOW = [p('1.ods1', 'Sadzba je beta percent.'), p('2', 'Nezmenené znenie.'), p('3', 'Vložený paragraf.')]
const NEXT = [p('1.ods1', 'Sadzba je gama percent.')]
// Gap: nothing indexed for 2025-01-01 .. 2025-06-30.
function fixture(path = tmp()) {
    const db = openDb(path)
    storeAct(db, act('2024-01-01', '2024-01-01', '2024-12-31'), OLD)
    storeAct(db, act('2025-07-01', '2025-07-01', '2026-12-31'), NOW)
    storeAct(db, act('2027-01-01', '2027-01-01', null), NEXT)
    return db
}
const T = (db, today = TODAY) => tools(db, { today: () => today })

test('default: latest version already effective; a future one becomes current on its date, not before', () => {
    const db = fixture()
    assert.match(T(db).get_provision({ id: 'sk-t:§1.ods1' }).text, /beta/)
    assert.match(T(db, '2026-12-31').get_provision({ id: 'sk-t:§1.ods1' }).text, /beta/)
    assert.match(T(db, '2027-01-01').get_provision({ id: 'sk-t:§1.ods1' }).text, /gama/)
    const [a] = T(db).list_acts()
    assert.equal(a.version, '2025-07-01')
    assert.deepEqual(a.versions.map((v) => v.status), ['historical', 'effective', 'future'])
})

test('as_of: inclusive boundaries, changed, repealed and inserted provisions', () => {
    const t = T(fixture())
    const get = (id, as_of) => t.get_provision({ id: `sk-t:§${id}`, as_of })
    assert.match(get('1.ods1', '2024-01-01').text, /alfa/)
    assert.match(get('1.ods1', '2024-12-31').text, /alfa/)
    assert.match(get('1.ods1', '2025-07-01').text, /beta/)
    assert.match(get('1.ods1', '2027-01-01').text, /gama/)
    assert.match(get('1.ods2', '2024-06-01').text, /omega/)
    const repealed = get('1.ods2', '2026-01-01')
    assert.equal(repealed.code, 'not_in_version')
    assert.deepEqual(repealed.in_versions.map((v) => v.version), ['2024-01-01'])
    assert.equal(get('3', '2024-06-01').code, 'not_in_version')
    const r = get('1.ods1', '2024-06-01')
    assert.equal(r.id, 'sk-t:§1.ods1')
    assert.equal(r.binding_url, 'https://pdf/2024-01-01')
    assert.equal(r.effective_to, '2024-12-31')
    assert.equal(r.as_of, '2024-06-01')
})

test('get_article never mixes versions', () => {
    const t = T(fixture())
    assert.deepEqual(t.get_article({ id: 'sk-t:§1', as_of: '2024-06-01' }).provisions.map((x) => x.text), ['Sadzba je alfa percent.', 'Zrušený odsek omega.'])
    assert.deepEqual(t.get_article({ id: 'sk-t:§1' }).provisions.map((x) => x.text), ['Sadzba je beta percent.'])
})

test('search: full text is filtered by version', () => {
    const t = T(fixture())
    assert.equal(t.search_law({ query: 'alfa' }).results.length, 0)
    assert.equal(t.search_law({ query: 'gama' }).results.length, 0)
    const hit = t.search_law({ query: 'alfa', as_of: '2024-06-01' }).results
    assert.deepEqual(hit.map((r) => [r.id, r.version]), [['sk-t:§1.ods1', '2024-01-01']])
    assert.equal(t.search_law({ query: 'sadzba', as_of: '2024-06-01' }).results.length, 1)
    assert.equal(t.search_law({ query: 'gama', act: t.list_acts()[0].versions[2].version_id }).results.length, 1)
})

test('dates without coverage give no text and no citation, in every dated tool', () => {
    const t = T(fixture())
    for (const as_of of ['2023-12-31', '2025-03-01']) {
        assert.equal(t.get_provision({ id: 'sk-t:§1.ods1', as_of }).code, 'no_coverage')
        assert.equal(t.get_article({ id: 'sk-t:§1', as_of }).code, 'no_coverage')
        const [c] = t.cite({ ids: ['sk-t:§1.ods1'], as_of }).citations
        assert.deepEqual([c.ok, c.code], [false, 'no_coverage'])
        const s = t.search_law({ query: 'sadzba', as_of })
        assert.deepEqual([s.results.length, s.unavailable[0].act, s.unavailable[0].code], [0, 'sk-t', 'no_coverage'])
        assert.equal(t.search_law({ query: 'sadzba', act: 'sk-t', as_of }).code, 'no_coverage')
        const [a] = t.list_acts({ as_of })
        assert.deepEqual([a.code, a.version], ['no_coverage', undefined])
    }
})

test('invalid as_of is an error everywhere, including impossible calendar dates', () => {
    const t = T(fixture())
    for (const as_of of ['2026-02-30', '1.1.2026', '', 20260101, null]) {
        for (const r of [t.list_acts({ as_of }), t.search_law({ query: 'sadzba', as_of }), t.get_provision({ id: 'sk-t:§2', as_of }), t.get_article({ id: 'sk-t:§2', as_of }), t.cite({ ids: ['sk-t:§2'], as_of })]) assert.equal(r.code, 'invalid_date', String(as_of))
    }
    assert.ok(isoDate('2028-02-29'))
})

test('overlapping intervals are ambiguous; unknown bounds are never used for a dated answer', () => {
    const db = openDb(tmp())
    storeAct(db, act('2024-01-01', '2024-01-01', '2025-12-31'), OLD)
    storeAct(db, act('2025-07-01', '2025-07-01', null), NOW)
    storeAct(db, { id: 'eu-u', title: 'U', short: 'U', version: '2026-01-01', url: 'https://e' }, [{ ...p('1', 'Sadzba únie.'), id: 'eu-u:art1' }])
    const t = T(db)
    const amb = t.get_provision({ id: 'sk-t:§2', as_of: '2025-08-01' })
    assert.equal(amb.code, 'ambiguous')
    assert.equal(amb.versions.length, 2)
    assert.equal(t.get_provision({ id: 'eu-u:art1', as_of: '2026-06-01' }).code, 'unknown_bounds')
    assert.equal(t.get_provision({ id: 'eu-u:art1' }).status, 'unknown_bounds')
    assert.equal(t.search_law({ query: 'sadzba', as_of: '2026-06-01' }).unavailable[0].act, 'eu-u')
})

test('exact-version citation survives a refresh and still checks the old text', () => {
    const db = fixture()
    const old = T(db).get_provision({ id: 'sk-t:§1.ods1' }).citation
    storeAct(db, act('2025-07-01', '2025-07-01', '2026-12-31'), [p('1.ods1', 'Opravené znenie delta.')])
    const t = T(db)
    assert.match(t.get_provision({ id: 'sk-t:§1.ods1' }).text, /delta/)
    const [c] = t.cite({ ids: [old] }).citations
    assert.deepEqual([c.ok, c.start, c.citation, c.status], [true, 'Sadzba je beta percent.', old, 'superseded'])
    assert.match(t.get_article({ id: old }).provisions[0].text, /beta/)
    assert.equal(t.cite({ ids: [old], as_of: '2024-06-01' }).citations[0].code, 'version_mismatch')
    assert.equal(t.cite({ ids: ['sk-t@2025-07-01+000000000000:§1.ods1'] }).citations[0].code, 'unknown_version')
    assert.match(t.get_provision({ id: 'sk-t@2024-01-01:§1.ods1' }).text, /alfa/)
})

test('repeated build is idempotent; stored provisions cannot be changed or deleted', () => {
    const path = tmp()
    fixture(path).close()
    const db = fixture(path)
    const n = (t) => db.prepare(`SELECT count(*) c FROM ${t}`).get().c
    assert.deepEqual([n('act_versions'), n('version_provisions')], [3, 7])
    assert.equal(T(db).search_law({ query: 'beta' }).results.length, 1)
    assert.throws(() => db.exec('DELETE FROM version_provisions'), /immutable/)
    assert.throws(() => db.exec("UPDATE version_provisions SET text = 'x'"), /immutable/)
})

test('a failed store rolls back completely', () => {
    const db = fixture()
    const before = T(db).list_acts()
    assert.throws(() => storeVersions(db, [{ act: act('2028-01-01', '2028-01-01', null), provisions: NEXT }, { act: act('2029-01-01', '2029-01-01', null), provisions: [p('1', 'a'), p('1', 'b')] }]), /duplicate/)
    assert.throws(() => storeAct(db, act('2028-01-01', '2028-01-01', null), [{ ...p('9', 'x'), text: null }]))
    assert.throws(() => storeAct(db, act('2028-01-01', '2028-01-01', null), []), /no provisions/)
    assert.deepEqual(T(db).list_acts(), before)
})

const row = (v, from, to) => `<tr class="effectivenessHistoryItem" data-iri="/SK/ZZ/2020/1/${v}" data-vyhlasene="0" data-ucinnostod="${from}" data-ucinnostdo="${to}"><td><a href="${v}.html"><span>x</span></a></td></tr>`
const LIST = `<tr class="effectivenessHistoryItem" data-iri="/SK/ZZ/2020/1/vyhlasene_znenie" data-vyhlasene="1" data-ucinnostod="" data-ucinnostdo=""></tr>${row('20240101', '2024-01-01', '2025-12-31')}${row('20260101', '2026-01-01', '2026-12-31')}${row('20270101', '2027-01-01', '')}`
const page = (from, word) => `<html><tr><td class="title">Dátum vyhlásenia:</td><td class="value_bold">07.03.2020</td></tr><tr><td class="title">Dátum účinnosti od:</td><td class="value">${from}</td></tr><div id="paragraf-1.text">Sadzba ${word}.</div></html>\n`
const PAGES = { '': LIST, '20240101.html': page('01.01.2024', 'stará'), '20260101.html': page('01.01.2026', 'platná'), '20270101.html': page('01.01.2027', 'budúca') }
const SK = { id: 'sk-2020-1', kind: 'sk', year: 2020, no: 1, title: 'Z', short: 'Z' }
const opts = (pages, versions) => ({ versions, today: TODAY, pause: async () => {}, get: async (url) => {
    const body = pages[url.split('/2020/1/')[1]]
    if (body === undefined) throw new Error(`404 ${url}`)
    return { text: async () => body }
} })

test('Slov-lex version list and page metadata', () => {
    assert.deepEqual(versionList(LIST)[2], { version: '2027-01-01', from: '2027-01-01', to: null })
    assert.equal(versionList(LIST).length, 3)
    assert.deepEqual(pageMeta(PAGES['20240101.html']), { published: '2020-03-07', from: '2024-01-01', complete: true })
    assert.equal(pageMeta('<html><div>cut').complete, false)
})

test('build: current version by default, explicit versions on request, unlisted date fails', async () => {
    const db = openDb(tmp())
    await refresh(db, SK, opts(PAGES))
    assert.deepEqual(T(db).list_acts()[0].versions.map((v) => v.version), ['2026-01-01'])
    await refresh(db, SK, opts(PAGES, ['2024-01-01', '2027-01-01']))
    const [a] = T(db).list_acts()
    assert.deepEqual(a.versions.map((v) => [v.version, v.effective_to, v.published]), [['2024-01-01', '2025-12-31', '2020-03-07'], ['2026-01-01', '2026-12-31', '2020-03-07'], ['2027-01-01', null, '2020-03-07']])
    assert.equal(a.version, '2026-01-01')
    assert.match(a.versions[0].source_hash, /^[0-9a-f]{64}$/)
    await assert.rejects(refresh(db, SK, opts(PAGES, ['2024-02-02'])), /2024-02-02/)
})

test('build: truncated, wrong or missing page keeps the previous index untouched', async () => {
    const db = openDb(tmp())
    await refresh(db, SK, opts(PAGES))
    const before = T(db).list_acts()
    const cut = PAGES['20270101.html'].replace('</html>', '')
    for (const bad of [cut, page('01.01.2026', 'iná'), '<html></html>', undefined]) await assert.rejects(refresh(db, SK, opts({ ...PAGES, '20270101.html': bad }, ['2024-01-01', '2027-01-01'])))
    await assert.rejects(refresh(db, SK, opts({ ...PAGES, '': '<html>údržba</html>' })))
    assert.deepEqual(T(db).list_acts(), before)
})

test('refresh closes an open interval; a version withdrawn from the official list is kept but not selected', async () => {
    const db = openDb(tmp())
    await refresh(db, SK, opts({ ...PAGES, '': LIST.replace('"2026-12-31"', '""') }, ['2027-01-01']))
    const future = T(db).list_acts()[0].versions[1].version_id
    assert.equal(T(db).get_provision({ id: 'sk-2020-1:§1', as_of: '2027-02-01' }).code, 'ambiguous')
    await refresh(db, SK, opts(PAGES))
    assert.match(T(db).get_provision({ id: 'sk-2020-1:§1', as_of: '2027-02-01' }).text, /budúca/)
    await refresh(db, SK, opts({ ...PAGES, '': LIST.replace(row('20270101', '2027-01-01', ''), '') }))
    assert.equal(T(db).get_provision({ id: 'sk-2020-1:§1', as_of: '2027-02-01' }).code, 'no_coverage')
    assert.equal(T(db).get_provision({ id: future.concat(':§1') }).status, 'withdrawn')
})

test('v0.2.0 index: imported without touching old tables; bounds unknown until rebuilt', async () => {
    const path = tmp()
    const old = new DatabaseSync(path)
    old.exec(`CREATE TABLE acts (id TEXT PRIMARY KEY, title TEXT, short TEXT, version TEXT, url TEXT, binding_url TEXT, dates TEXT, built_at TEXT);
CREATE TABLE provisions (id TEXT PRIMARY KEY, act TEXT NOT NULL, label TEXT, title TEXT, text TEXT NOT NULL, url TEXT);
INSERT INTO acts VALUES ('sk-2020-1','Z','Z','2026-01-01','https://u','https://pdf','[]','2026-05-31T00:00:00.000Z');
INSERT INTO provisions VALUES ('sk-2020-1:§1','sk-2020-1','§ 1','','Sadzba platná.','https://u');`)
    old.close()
    const db = openDb(path)
    const r = T(db).get_provision({ id: 'sk-2020-1:§1' })
    assert.deepEqual([r.text, r.status, r.indexed_at], ['Sadzba platná.', 'unknown_bounds', '2026-05-31T00:00:00.000Z'])
    assert.equal(T(db).get_provision({ id: 'sk-2020-1:§1', as_of: TODAY }).code, 'unknown_bounds')
    await refresh(db, SK, opts(PAGES))
    const after = T(db).get_provision({ id: 'sk-2020-1:§1', as_of: TODAY })
    assert.deepEqual([after.citation, after.effective_from], [r.citation, '2026-01-01'])
    assert.equal(db.prepare('SELECT count(*) c FROM provisions').get().c, 1)
    db.close()
    assert.equal(T(openDb(path)).list_acts()[0].versions.length, 1)
    const newer = new DatabaseSync(path)
    newer.exec('PRAGMA user_version = 99')
    newer.close()
    assert.throws(() => openDb(path), /99/)
})

test('freshness: dates past the last source check and expired versions carry a warning', () => {
    const db = openDb(tmp())
    storeAct(db, act('2025-07-01', '2025-07-01', '2026-12-31'), NOW)
    assert.match(T(db, '2027-02-01').get_provision({ id: 'sk-t:§2' }).warning, /2026-12-31/)
    storeAct(db, act('2027-01-01', '2027-01-01', null), NEXT)
    assert.match(T(db).get_provision({ id: 'sk-t:§1.ods1', as_of: '2099-01-01' }).warning, /overen/)
    assert.equal(T(db).get_provision({ id: 'sk-t:§2', as_of: '2025-08-01' }).warning, undefined)
})

test('obligations: only duties whose quote is still in the current text', () => {
    const db = fixture()
    schema(db)
    const ins = db.prepare("INSERT INTO obligations (provision_id, act, role, duty, quote) VALUES ('sk-t:§1.ods1', 'sk-t', 'vyrobca', ?, ?)")
    ins.run('stará', 'Sadzba je alfa percent.')
    ins.run('nová', 'Sadzba je beta percent.')
    const r = T(db).obligations_by_role({ role: 'vyrobca' })
    assert.deepEqual([r.obligations.map((o) => o.duty), r.outdated], [['nová'], 1])
})

test('check: reports changed official bounds and withdrawn versions, not unknown ones', () => {
    const list = versionList(LIST)
    const v = (version, effective_from, effective_to) => ({ version, effective_from, effective_to })
    assert.deepEqual(drift([v('2026-01-01', '2026-01-01', '2026-12-31'), v('2024-01-01', null, null)], list), [])
    assert.equal(drift([v('2026-01-01', '2026-01-01', null), v('2025-05-05', '2025-05-05', null)], list).length, 2)
})

test('tools/list: as_of is optional on the dated tools', async () => {
    const { result } = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    const dated = result.tools.filter((x) => x.inputSchema.properties.as_of).map((x) => x.name)
    assert.deepEqual(dated, ['list_acts', 'search_law', 'get_provision', 'get_article', 'cite'])
    assert.ok(result.tools.every((x) => !x.inputSchema.required?.includes('as_of')))
})
