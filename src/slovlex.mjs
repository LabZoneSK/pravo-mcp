// Slov-lex static HTML (static.slov-lex.sk) -> provisions: paragraph (§) and subsection (odsek) with letters and points
// inside, amending and final articles (Čl.), annexes and footnotes. The HTML is informative; the binding text is the PDF
// the page links to. Pure, no dependencies.

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const decode = (s) => s.replace(/&(#\d+|[a-z]+);/g, (m, e) => (e[0] === '#' ? String.fromCodePoint(Number(e.slice(1))) : ENT[e] ?? m))
const CELL = '\u0001', ROW = '\u0002' // table marks that survive whitespace folding
const fold = (s) => decode(s).replace(/\s+/g, ' ').replace(/ ?\u0001 ?(?=\u0002|$)/g, '').replace(/ ?\u0001 ?/g, ' | ').replace(/ ?\u0002 ?/g, '\n').trim()

const href = (attrs) => decode(/\bhref="([^"]*)"/.exec(attrs)?.[1] ?? '')

// Pure: text of the page in document order, [{id, text, refs, group, host}] per innermost element with an id. An id with "#" marks a
// link inside a text and belongs to its parent. group: id of the enclosing group of paragraphs, whose heading titles them.
// host: id of the enclosing quotation in an amending article; a § quoted there is text of another act.
function blocks(html) {
    const start = html.indexOf('id="predpis"')
    // <sup>1a</sup>) is a footnote mark and stays as "1a)"; m<sup>2</sup> becomes m².
    const src = (start < 0 ? html : html.slice(html.lastIndexOf('<', start))).replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<sup[^>]*>([\s\S]*?)<\/sup>(?=(?:\s|<[^>]*>)*(\)?))/g, (m, inner, paren) => (/^\d+$/.test(inner) && !paren ? [...inner].map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[c]).join('') : inner))
    const out = [], stack = [], pdfs = []
    let inPdfLink = false, link = null
    for (const [tag, close, name, attrs] of src.matchAll(/<(\/?)([a-z][a-z0-9]*)\b((?:"[^"]*"|[^>"])*)>|[^<]+|</gi)) {
        const owner = stack.findLast((id) => id && !id.includes('#'))
        const add = (t) => {
            if (!owner || inPdfLink) return
            if (link) link.text += t
            if (out.at(-1)?.id === owner) out.at(-1).text += t
            else out.push({ id: owner, text: t, refs: [], host: stack.findLast((id) => /^predpis\.clanok-.*\.citat$/.test(id)), group: stack.findLast((id) => /(^|\.)skupinaParagrafov-[^.]*$/.test(id)) })
        }
        if (!name) add(tag)
        else if (name === 'div') { if (close) stack.pop(); else stack.push(/\bid="([^"]*)"/.exec(attrs)?.[1] ?? '') }
        else if (name === 'a' && close) {
            if (link && fold(link.text)) out.at(-1).refs.push({ text: fold(link.text), href: link.href })
            inPdfLink = false
            link = null
        }
        else if (name === 'a' && attrs.includes('predpis-pdf-priloha')) { inPdfLink = true; pdfs.push({ id: owner, href: href(attrs) }) }
        else if (name === 'a' && href(attrs)) link = { text: '', href: href(attrs) }
        else if (/^t[dh]$/.test(name) && close) add(CELL)
        else if (name === 'tr' && close) add(ROW)
        else if (name === 'br' || name === 'p') add(' ')
    }
    return { pdfs, out: out.map((b) => ({ ...b, text: fold(b.text) })).filter((b) => b.text) }
}

// "odsek-1" -> "ods1", "pismeno-a" -> "pisma", "bod~1" -> "bod~1"; null for anything else.
const seg = (s) => { const m = /^(odsek|pismeno|bod)(?:-(\w+))?(~\d+)?$/.exec(s); return m && `${{ odsek: 'ods', pismeno: 'pism', bod: 'bod' }[m[1]]}${m[2] ?? ''}${m[3] ?? ''}` }
// Pure: "ods1.pisma.bod2" -> " ods. 1 písm. a) bod 2".
export const segLabel = (path) => path.split('.').filter(Boolean).map((s) => s.replace(/~\d+$/, '')).map((s) => (s.startsWith('ods') ? ` ods. ${s.slice(3)}` : s.startsWith('pism') ? ` písm. ${s.slice(4)})` : ` bod ${s.slice(3)}`.trimEnd())).join('')

// Pure: one act page -> {provisions: [{id, label, title, text, anchors, refs}], unsupported: [{id, label, reason, url}]}.
// anchors: {"pisma.bod1": [from, to]} exact slices of text. Sections that exist only as a PDF are listed, not guessed.
// refs: the links Slov-lex itself put in the text, [{text, id, url, at}]; at = the letter or point they stand in, no id = the
// link leads to something the index has no id for. A citation that is not a link is not turned into one.
export function parseSlovlexPage(html, act) {
    const { out, pdfs } = blocks(html)
    const groups = new Map(), titles = new Map(), names = new Map(), headings = new Map(), annexes = new Map()
    let links = [] // of the block being placed
    const put = (key, make, path, kind, text) => {
        if (!groups.has(key)) groups.set(key, { ...make, text: '', anchors: {}, refs: [] })
        const g = groups.get(key)
        g.refs.push(...links.map((l) => ({ ...l, at: path.join('.') })))
        // A label, a table or a block after the list starts a new line; the text after its own label continues it.
        const glue = !g.text ? '' : kind === 'text' && g.last === `${path.join('.')}|oznacenie` ? ' ' : kind === 'inline' ? ' ' : '\n'
        g.text += glue
        const from = g.text.length
        g.text += text
        g.last = `${path.join('.')}|${kind}`
        path.forEach((_, i) => { const k = path.slice(0, i + 1).join('.'); g.anchors[k] = [g.anchors[k]?.[0] ?? from, g.text.length] })
    }
    for (const { id, text, refs, group, host } of out) {
        const parts = (host ?? id).split('.')
        const last = parts.at(-1)
        links = refs
        const kind = last === 'oznacenie' ? 'oznacenie' : 'text'
        const par = /^paragraf-(\d+[a-z]*(?:~\d+)?)$/.exec(parts[0])?.[1]
        const clanok = parts[0] === 'predpis' && /^clanok-(\w+(?:~\d+)?)$/.exec(parts[1] ?? '')?.[1]
        if (/^skupinaParagrafov-/.test(parts.at(-2) ?? '')) headings.set(parts.slice(0, -1).join('.'), [headings.get(parts.slice(0, -1).join('.')), text].filter(Boolean).join(' '))
        else if (/^(cast|hlava|diel|oddiel)(-|$)/.test(parts.at(-2) ?? '')) continue // headings of parts of the act
        else if (par) {
            if (parts.length === 2 && last === 'nadpis') { titles.set(par, text); continue }
            const path = parts.slice(1, -1).map(seg).filter(Boolean)
            const ods = path[0]?.startsWith('ods') ? path.shift() : ''
            if (last === 'oznacenie' && !path.length) continue // "§ 1", "(1)": the id already says it
            put(`§${par}|${ods}`, { id: `§${par}${ods && `.${ods}`}`, label: `§ ${par.replace(/~\d+$/, '')}${segLabel(ods)}`, title: () => titles.get(par) ?? headings.get(group) ?? '' }, path, kind, text)
        } else if (clanok) {
            if (parts.length === 3 && last === 'oznacenie') { names.set(clanok, text); continue }
            if (parts.length === 3 && last === 'nadpis') { titles.set(`cl${clanok}`, text); continue }
            const top = seg(parts[2]) ?? ''
            if (last === 'oznacenie' && parts.length === 4) continue
            const quoted = parts.some((p) => p === 'citat' || p.startsWith('blokTextu'))
            put(`cl${clanok}|${top}`, { id: `cl${clanok}${top && `.${top}`}`, label: () => `${names.get(clanok) ?? `Čl. ${clanok}`}${segLabel(top)}`, title: () => titles.get(`cl${clanok}`) ?? '' }, [], quoted ? 'inline' : kind, text)
        } else if (parts[0] === 'prilohy' && parts.length > 2) {
            const key = parts[1]
            if (parts.length === 3 && last === 'oznacenie') { annexes.set(key, text); continue }
            put(key, { annex: key }, [parts.slice(2, -1).join('.')].filter(Boolean), kind, text)
        } else if (parts[0] === 'poznamky' && last !== 'oznacenie') {
            const n = parts[1].replace('poznamka-', '')
            // Slov-lex keeps footnotes of repealed text on the page; the binding PDF does not print them.
            if (!html.includes(`href="#poznamky.poznamka-${n}"`)) continue
            put(parts[1], { id: `pozn${n}`, label: `Poznámka pod čiarou ${n})`, title: '' }, [], 'text', text)
        }
    }
    // "Príloha č. 1 k zákonu …" -> priloha1; an annex without a number -> priloha.
    const annexKeys = [...new Set([...annexes.keys(), ...[...groups.values()].map((g) => g.annex).filter(Boolean)])]
    const annexId = (key) => {
        const own = (k) => /^príloha\s+č\.\s*(\d+[a-z]*)/i.exec(annexes.get(k) ?? '')?.[1] ?? ''
        const n = annexKeys.slice(0, annexKeys.indexOf(key)).filter((k) => own(k) === own(key)).length
        return { id: `priloha${own(key)}${n ? `~${n}` : ''}`, label: `Príloha${own(key) && ` č. ${own(key)}`}`, title: annexes.get(key) ?? '' }
    }
    // "#paragraf-17.odsek-2.pismeno-c", "../../../../SK/ZZ/2009/563/#paragraf-3" -> provision or act id.
    const target = (link) => {
        const [path, frag = ''] = link.split('#')
        const other = /\/SK\/ZZ\/(\d+)\/(\d+)\/(?:\d{8}(?:\.html)?)?$/.exec(path)
        if (path && !other) return undefined
        const to = other ? `sk-${other[1]}-${other[2]}` : act.id
        if (!frag) return other ? to : undefined
        const [head, ...rest] = frag.replace(/\.(nadpis|oznacenie|text)$/, '').split('.')
        const par = /^paragraf-(\d+[a-z]*(?:~\d+)?)$/.exec(head)?.[1]
        if (par && rest.every(seg)) return `${to}:${[`§${par}`, ...rest.map(seg)].join('.')}`
        const note = /^poznamka-(.+)$/.exec(rest[0] ?? '')?.[1]
        if (head === 'poznamky' && note) return `${to}:pozn${note}`
        // A link into a part of an annex leads to the annex.
        if (head === 'prilohy' && !other && annexKeys.includes(rest[0])) return `${to}:${annexId(rest[0]).id}`
        return undefined
    }
    const reference = ({ text, href: link, at }) => {
        const id = target(link)
        const url = URL.canParse(link, act.url) ? new URL(link, act.url).href : link
        return { text, ...(id ? { id } : {}), url, ...(at ? { at } : {}) }
    }
    const value = (v) => (typeof v === 'function' ? v() : v)
    const provisions = [...groups.values()].map((g) => {
        const { id, label, title } = g.annex ? annexId(g.annex) : g
        const anchors = g.annex ? {} : g.anchors
        return { id: `${act.id}:${id}`, label: value(label), title: value(title), text: g.text, ...(Object.keys(anchors).length ? { anchors } : {}), ...(g.refs.length ? { refs: g.refs.map(reference) } : {}) }
    })
    const unsupported = [
        ...pdfs.map(({ id, href }) => ({ ...annexId(id.split('.')[1]), reason: 'len v PDF', url: new URL(href, act.url ?? 'https://static.slov-lex.sk/').href })),
        ...annexKeys.filter((k) => !groups.has(k) && !pdfs.some((p) => p.id.split('.')[1] === k)).map((k) => ({ ...annexId(k), reason: 'bez textu na stránke', url: act.url })),
    ].map(({ id, label, reason, url }) => ({ id: `${act.id}:${id}`, label, reason, url }))
    return { provisions, unsupported }
}
export const parseSlovlex = (html, act) => parseSlovlexPage(html, act).provisions

// Pure: newest version date (YYYYMMDD) on a Slov-lex version list page that is not after `today`.
export function latestVersion(listHtml, today = new Date()) {
    const max = today.toISOString().slice(0, 10).replace(/-/g, '')
    return [...new Set([...listHtml.matchAll(/href="(\d{8})\.html"/g)].map((m) => m[1]))].filter((d) => d <= max).sort().at(-1) ?? null
}

const day = (v) => `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6)}`
const skDate = (d) => d?.split('.').reverse().join('-') ?? null

// Pure: every consolidated version on a Slov-lex version list page with its official bounds (inclusive; to null = open).
export function versionList(listHtml) {
    return [...listHtml.matchAll(/<tr[^>]*\bdata-iri="[^"]*\/(\d{8})"[^>]*>/g)].map(([tr, v]) => {
        const attr = (n) => new RegExp(`data-${n}="(\\d{4}-\\d{2}-\\d{2})"`).exec(tr)?.[1] ?? null
        return { version: day(v), from: attr('ucinnostod'), to: attr('ucinnostdo') }
    })
}

// Pure: what a version page says about itself, to check that the whole and the right page arrived.
export function pageMeta(html) {
    const field = (name) => skDate(new RegExp(`${name}:</td><td[^>]*>(\\d{2}\\.\\d{2}\\.\\d{4})<`).exec(html)?.[1])
    return { published: field('Dátum vyhlásenia'), from: field('Dátum účinnosti od'), complete: /<\/html>\s*$/.test(html) }
}
