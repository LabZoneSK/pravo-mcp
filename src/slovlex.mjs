// Slov-lex static HTML (static.slov-lex.sk) -> provisions per paragraph (§) and subsection (odsek), letters inside.
// The HTML is informative; the binding text is the PDF the page links to. Pure, no dependencies.

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' }
const clean = (s) => s.replace(/<[^>]+>/g, '').replace(/&(#\d+|[a-z]+);/g, (m, e) => (e[0] === '#' ? String.fromCodePoint(Number(e.slice(1))) : ENT[e] ?? m))
    .replace(/\s+/g, ' ').trim()

// Pure: [{id, label, title, text}] for one act. act: {id}.
export function parseSlovlex(html, act) {
    // Leaf divs (.text, .oznacenie, .nadpis) hold inline links to other acts; keep their text up to the closing </div>.
    const divs = [...html.matchAll(/<div[^>]*\bid="(paragraf-[^"]+\.(?:text|oznacenie|nadpis))"[^>]*>([\s\S]*?)<\/div>/g)]
        .map((m) => ({ id: m[1], text: clean(m[2].replace(/<sup[^>]*>[\s\S]*?<\/sup>/g, '')) }))
    const groups = new Map()
    const titles = new Map()
    for (const d of divs) {
        const p = /^paragraf-(\d+[a-z]*)/.exec(d.id)?.[1]
        if (!p) continue
        if (d.id === `paragraf-${p}.nadpis`) { titles.set(p, d.text); continue }
        if (!/\.(text|oznacenie)$/.test(d.id) || !d.text) continue
        const ods = /\.odsek-(\d+[a-z]*)/.exec(d.id)?.[1] ?? null
        const key = `${p}|${ods ?? ''}`
        if (!groups.has(key)) groups.set(key, { p, ods, parts: [] })
        if (d.id.endsWith('.oznacenie') && !/pismeno|bod/.test(d.id)) continue // "(1)" labels: the id already says it
        groups.get(key).parts.push(d.text)
    }
    return [...groups.values()].map((g) => ({
        id: `${act.id}:§${g.p}${g.ods ? `.ods${g.ods}` : ''}`,
        label: `§ ${g.p}${g.ods ? ` ods. ${g.ods}` : ''}`,
        title: titles.get(g.p) ?? '',
        text: g.parts.join(' ').replace(/\s+([a-z]\))\s/g, '\n$1 ').trim(),
    })).filter((x) => x.text)
}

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
