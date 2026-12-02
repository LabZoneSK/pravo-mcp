import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openDb, storeAct } from '../src/db.mjs'
import { parseFormex, text } from '../src/formex.mjs'
import { ftsQuery, handle, resolveRole, snippet, tools } from '../src/server.mjs'
import { extract, schema, verified } from '../src/obligations.mjs'
import { latestVersion, parseSlovlex } from '../src/slovlex.mjs'
import { baseCelex, newer } from '../src/check.mjs'
import { items } from '../src/checklist.mjs'

const FMX = `<ARTICLE IDENTIFIER="003"><TI.ART>Článok 3</TI.ART><STI.ART>Vymedzenie pojmov</STI.ART><ALINEA><P>Na účely:</P><LIST><ITEM><NP><NO.P>1.</NO.P><TXT><QUOT.START CODE="201E"/>a<QUOT.END CODE="201C"/> je A;</TXT></NP></ITEM><ITEM><NP><NO.P>2.</NO.P><TXT>b</TXT></NP></ITEM><ITEM><NP><NO.P>3.</NO.P><TXT>c</TXT></NP></ITEM><ITEM><NP><NO.P>4.</NO.P><TXT>d</TXT></NP></ITEM></LIST></ALINEA></ARTICLE>
<ARTICLE IDENTIFIER="004"><TI.ART>Článok 4</TI.ART><STI.ART>Gramotnosť v oblasti AI</STI.ART><PARAG IDENTIFIER="004.001"><NO.PARAG>1.</NO.PARAG><ALINEA>Poskytovatelia prijmú opatrenia.<NOTE>poznámka</NOTE></ALINEA></PARAG><PARAG IDENTIFIER="004.002"><NO.PARAG>2.</NO.PARAG><ALINEA>Komisia podporuje.</ALINEA></PARAG></ARTICLE>
<ARTICLE IDENTIFIER="113"><TI.ART>Článok 113</TI.ART><STI.ART>Nadobudnutie účinnosti</STI.ART><ALINEA>Uplatňuje sa od 2. augusta 2026.</ALINEA></ARTICLE>
<CONS.ANNEX><TITLE><TI><P>PRÍLOHA III</P></TI></TITLE><P>Návod na použitie</P></CONS.ANNEX>`

const SLX = `<div class="paragraf" id="paragraf-2"><div id="paragraf-2.oznacenie">§ 2</div><div id="paragraf-2.nadpis">Základné pojmy</div>
<div id="paragraf-2.odsek-1"><div id="paragraf-2.odsek-1.oznacenie">(1)</div><div id="paragraf-2.odsek-1.text">Na účely tohto zákona sa rozumie</div>
<div id="paragraf-2.odsek-1.pismeno-a"><div id="paragraf-2.odsek-1.pismeno-a.oznacenie">a)</div><div id="paragraf-2.odsek-1.pismeno-a.text"> výrobkom vec,</div></div></div></div>`

test('Formex: paragraphs, numbered points, plain articles, annexes; notes dropped, quotes kept', () => {
    const p = parseFormex(FMX, { id: 'eu-x' })
    const by = Object.fromEntries(p.map((x) => [x.id, x]))
    assert.equal(by['eu-x:art4.par1'].label, 'Čl. 4 ods. 1')
    assert.equal(by['eu-x:art4.par1'].text, '1. Poskytovatelia prijmú opatrenia.')
    assert.equal(by['eu-x:art4.par1'].title, 'Gramotnosť v oblasti AI')
    assert.equal(by['eu-x:art3.pt1'].text, '1. „a“ je A;')
    assert.ok(by['eu-x:art113'].text.includes('2. augusta 2026'))
    assert.equal(by['eu-x:annexIII'].label, 'Príloha III')
    assert.equal(text('a &amp; b'), 'a & b')
})

test('Slov-lex: § and odsek ids, letters inside, title; newest version not after today', () => {
    const [p] = parseSlovlex(SLX, { id: 'sk-x' })
    assert.equal(p.id, 'sk-x:§2.ods1')
    assert.equal(p.label, '§ 2 ods. 1')
    assert.equal(p.title, 'Základné pojmy')
    assert.equal(p.text, 'Na účely tohto zákona sa rozumie\na) výrobkom vec,')
    assert.equal(latestVersion('href="20250101.html" href="20260530.html" href="20300101.html"', new Date('2026-11-28')), '20260530')
})

test('MCP tools: search without diacritics, get, article, dates by year, cite checks ids', async () => {
    const db = openDb(join(mkdtempSync(join(tmpdir(), 'pravo-')), 't.db'))
    storeAct(db, { id: 'eu-x', title: 'X', short: 'X', version: '2026-07-27', url: 'https://u', dates: [{ date: '2027-12-02', what: 'high-risk', source: 'eu-x:art113' }] }, parseFormex(FMX, { id: 'eu-x' }))
    const t = tools(db)
    assert.equal(t.search_law({ query: 'navod na pouzitie' }).results[0].id, 'eu-x:annexIII')
    assert.equal(t.get_provision({ id: 'eu-x:art4.par2' }).text, '2. Komisia podporuje.')
    assert.equal(t.get_article({ id: 'eu-x:art4' }).provisions.length, 2)
    assert.equal(t.get_article({ id: 'eu-x:art4' }).act_name, 'X')
    assert.deepEqual(t.applies_from({ year: 2027 }).dates.map((d) => d.date), ['2027-12-02'])
    assert.match(t.applies_from({ act: '2023/1230' }).error, /Neznámy predpis.*eu-x/)
    assert.equal(t.search_law({ query: 'navod', act: 'eu-x' }).results.length, 1)
    assert.match(t.get_provision({ id: 'eu-x:art4' }).error, /eu-x:art4\.par1, eu-x:art4\.par2/)
    assert.deepEqual(t.cite({ ids: ['eu-x:art4.par1', 'eu-x:art9', 'eu-x:art4'] }).citations.map((c) => c.ok), [true, false, true])
    assert.equal(t.cite({ ids: ['eu-x:art4'] }).citations[0].label, 'Čl. 4')
    assert.equal(ftsQuery('a "x" návod'), '"návod"')
    const r = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_provision', arguments: { id: 'eu-x:art4.par1' } } }, t)
    assert.match(r.result.content[0].text, /Nie je to právne poradenstvo/)
    assert.equal((await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, t)).result.tools.length, 7)
    assert.match(t.obligations_by_role({ role: 'vyrobca' }).error, /npm run obligations/)
})

test('every registered tool declares all four MCP annotation hints', async () => {
    const { result } = await handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    const hints = ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint']
    assert.equal(result.tools.length, 7)
    for (const tool of result.tools) {
        assert.equal(typeof tool.title, 'string', tool.name)
        assert.ok(tool.title.length > 0, tool.name)
        assert.equal(tool.annotations.title, tool.title, tool.name)
        for (const hint of hints) assert.equal(typeof tool.annotations[hint], 'boolean', `${tool.name} ${hint}`)
        assert.equal(tool.annotations.readOnlyHint, true, tool.name)
        assert.equal(tool.annotations.destructiveHint, false, tool.name)
        assert.equal(tool.annotations.idempotentHint, true, tool.name)
        assert.equal(tool.annotations.openWorldHint, false, tool.name)
    }
})

test('annexes: heading groups become section ids (annexIII.1.7.4.2), unheaded annexes split at numbered points', () => {
    const grseq = `<CONS.ANNEX><TITLE><TI><P>PRÍLOHA III</P></TI></TITLE><P>Úvod.</P><GR.SEQ LEVEL="5"><TITLE><TI><NP><NO.P>1.7.4.</NO.P><TXT>Návod na použitie</TXT></NP></TI></TITLE><P>Okrem povinností.</P><GR.SEQ LEVEL="6"><TITLE><TI><NP><NO.P>1.7.4.2.</NO.P><TXT>Obsah návodu</TXT></NP></TI></TITLE><LIST><ITEM><NP><NO.P>a)</NO.P><TXT>meno výrobcu;</TXT></NP></ITEM></LIST></GR.SEQ></GR.SEQ></CONS.ANNEX>`
    const p = Object.fromEntries(parseFormex(grseq, { id: 'eu-m' }).map((x) => [x.id, x]))
    assert.equal(p['eu-m:annexIII'].text, 'Úvod.')
    assert.equal(p['eu-m:annexIII.1.7.4'].text, 'Okrem povinností.')
    assert.equal(p['eu-m:annexIII.1.7.4.2'].label, 'Príloha III bod 1.7.4.2')
    assert.equal(p['eu-m:annexIII.1.7.4.2'].text, 'a) meno výrobcu;')
    assert.match(p['eu-m:annexIII.1.7.4.2'].title, /Obsah návodu/)
    const untitled = `<CONS.ANNEX><TITLE><TI><P>PRÍLOHA III</P></TI></TITLE><GR.SEQ LEVEL="5"><NP><NO.P>4.1.1.</NO.P><TXT>Na účely oddielu 4.1.</TXT></NP></GR.SEQ></CONS.ANNEX>`
    assert.deepEqual(parseFormex(untitled, { id: 'eu-u' }).map((x) => x.id), ['eu-u:annexIII.4.1.1'])
    const list = `<CONS.ANNEX><TITLE><TI><P>PRÍLOHA II</P></TI></TITLE><P>Zoznam:</P><GR.SEQ LEVEL="5"><P>1. Kryty;</P><P>2. Ochrany.</P></GR.SEQ></CONS.ANNEX>`
    assert.deepEqual(parseFormex(list, { id: 'eu-l' }).map((x) => x.id), ['eu-l:annexII', 'eu-l:annexII.1', 'eu-l:annexII.2'])
    const defs = `<ARTICLE IDENTIFIER="003"><TI.ART>Článok 3</TI.ART><LIST>${[1, 2, 3].map((i) => `<ITEM><NP><NO.P>${i}.</NO.P><TXT>pojem ${i}</TXT></NP></ITEM>`).join('')}<ITEM><NP><NO.P>16.</NO.P><TXT>úprava si vyžaduje:</TXT><P><LIST><ITEM><NP><NO.P>a)</NO.P><TXT>kryty, alebo</TXT></NP></ITEM><ITEM><NP><NO.P>b)</NO.P><TXT>stabilitu;</TXT></NP></ITEM></LIST></P></NP></ITEM></LIST></ARTICLE>`
    assert.match(parseFormex(defs, { id: 'eu-d' }).find((x) => x.id === 'eu-d:art3.pt16').text, /b\) ?stabilitu/)
    const flat = `<CONS.ANNEX><TITLE><TI><P>PRÍLOHA III</P></TI></TITLE><P>Systémy:</P><LIST><ITEM><NP><NO.P>1.</NO.P><TXT>Biometria</TXT></NP></ITEM><ITEM><NP><NO.P>2.</NO.P><TXT>Kritická infraštruktúra</TXT></NP></ITEM></LIST></CONS.ANNEX>`
    assert.deepEqual(parseFormex(flat, { id: 'eu-a' }).map((x) => x.id), ['eu-a:annexIII', 'eu-a:annexIII.1', 'eu-a:annexIII.2'])
})

test('inserted articles and paragraphs keep their letter; quoted paragraphs of other acts stay inside the article', () => {
    const x = `<ARTICLE IDENTIFIER="006"><TI.ART>Článok 6</TI.ART><STI.ART>Klasifikácia</STI.ART><PARAG IDENTIFIER="006.001"><NO.PARAG>1.</NO.PARAG><ALINEA>Prvý.</ALINEA></PARAG><PARAG IDENTIFIER="006.001A"><NO.PARAG>1a.</NO.PARAG><ALINEA>Vložený.</ALINEA></PARAG></ARTICLE>
<ARTICLE IDENTIFIER="025A"><TI.ART>Článok 25a</TI.ART><STI.ART>Núdzový režim</STI.ART><PARAG IDENTIFIER="025A.001"><NO.PARAG>1.</NO.PARAG><ALINEA>Nový.</ALINEA></PARAG></ARTICLE>
<ARTICLE IDENTIFIER="108"><TI.ART>Článok 108</TI.ART><STI.ART>Zmena</STI.ART><ALINEA>V článku 17 sa dopĺňa:<QUOT.S><PARAG IDENTIFIER="017.003"><ALINEA>Cudzí.</ALINEA></PARAG></QUOT.S></ALINEA></ARTICLE>`
    const ids = parseFormex(x, { id: 'eu-y' }).map((p) => p.id)
    assert.deepEqual(ids, ['eu-y:art6.par1', 'eu-y:art6.par1a', 'eu-y:art25a.par1', 'eu-y:art108'])
})

test('Slov-lex keeps the text of inline links; snippets are whole words', () => {
    const html = '<div id="paragraf-31.odsek-3.text"> Nariadenie vlády č. <a href="x">393/1999 Z. z.</a>, ktorým sa ustanovujú</div>'
    assert.equal(parseSlovlex(html, { id: 'sk-y' })[0].text, 'Nariadenie vlády č. 393/1999 Z. z., ktorým sa ustanovujú')
    assert.equal(snippet('Výrobcovia zabezpečia návod na použitie.', 'vyrobc', 20), 'Výrobcovia zabezpečia …')
})

test('obligations: only quotes found verbatim survive; the tool returns them by role with the provision id', async () => {
    const text = 'Výrobcovia zabezpečia, aby boli k strojovému zariadeniu priložené návod na použitie a informácie.'
    assert.deepEqual(verified([{ role: 'vyrobca', duty: 'priložiť návod', quote: 'Výrobcovia zabezpečia, aby boli k strojovému zariadeniu priložené návod' },
        { role: 'vyrobca', duty: 'vymyslené', quote: 'Výrobcovia musia platiť poplatok za každé zariadenie' }, { role: 'kto', duty: 'x', quote: text }], text).map((o) => o.duty), ['priložiť návod'])
    const fake = async () => ({ ok: true, json: async () => ({ message: { content: JSON.stringify({ obligations: [{ role: 'vyrobca', duty: 'priložiť návod', quote: 'priložené návod na použitie a informácie' }] }) } }) })
    assert.equal((await extract({ label: 'Čl. 10 ods. 7', title: 'Povinnosti', text }, { fetcher: fake }))[0].role, 'vyrobca')
    const db = openDb(join(mkdtempSync(join(tmpdir(), 'pravo-')), 'o.db'))
    storeAct(db, { id: 'eu-z', title: 'Z', short: 'Z', version: 'v', url: 'https://u' }, [{ id: 'eu-z:art10.par7', label: 'Čl. 10 ods. 7', title: 'Povinnosti výrobcov', text }])
    schema(db)
    db.prepare("INSERT INTO obligations (provision_id, act, role, duty, quote) VALUES ('eu-z:art10.par7', 'eu-z', 'vyrobca', 'priložiť návod', 'priložené návod')").run()
    db.prepare("INSERT INTO obligations_done (provision_id, n) VALUES ('eu-z:art10.par7', 1)").run()
    const r = tools(db).obligations_by_role({ role: 'vyrobca', query: 'navod' })
    assert.equal(r.obligations[0].id, 'eu-z:art10.par7')
    assert.equal(r.obligations[0].label, 'Čl. 10 ods. 7')
    assert.equal(tools(db).obligations_by_role({ role: 'Výrobca' }).obligations.length, 1)
    assert.equal(resolveRole('provider'), 'poskytovatel_ai')
    assert.equal(resolveRole('nasadzujúci subjekt'), 'nasadzujuci_subjekt')
    assert.match(tools(db).obligations_by_role({ role: 'xyz' }).error, /poskytovatel_ai/)
    assert.equal(tools(db).obligations_by_role({ role: 'vyrobca', query: 'poplatok' }).obligations.length, 0)
})

test('version check: newer consolidation and amendments after the indexed version', () => {
    assert.equal(baseCelex('02023R1230-20260727'), '32023R1230')
    const cons = [{ c: 'http://x/cellar/old', celex: '02023R1230-20260529', date: '2026-05-29' }, { c: 'http://x/cellar/new', celex: '02023R1230-20270115', date: '2027-01-15' }]
    const out = newer('2026-07-27', [...cons, { c: 'http://x/cellar/other', celex: '02020L1828-20280101', date: '2028-01-01' }], [{ celex: '32026R1744', date: '2026-07-08' }, { celex: '32027R0001', date: '2027-02-01' }], '32023R1230')
    assert.equal(out.length, 2)
    assert.match(out[0], /02023R1230-20270115.*cellar new/)
    assert.match(out[1], /32027R0001/)
    assert.deepEqual(newer('2026-07-27', cons.slice(0, 1), [], '32023R1230'), [])
})

test('checklist: lettered items in sequence; roman sub-items and continuations stay; a later numbered point ends the list', () => {
    const r = items('1. Úvod:\na) prvé;\nb) druhé vrátane:\ni) pod;\nii) pod;\nh) nie v poradí\nc) tretie;\n2. Iný bod.\nd) nepatrí')
    assert.deepEqual(r.map((x) => x.item), ['a', 'b', 'c'])
    assert.equal(r[1].text, 'b) druhé vrátane:\ni) pod;\nii) pod;\nh) nie v poradí')
    assert.deepEqual(items('Obsahuje:\n1. A\n2. B\n4. C').map((x) => x.text), ['1. A', '2. B\n4. C'])
})
