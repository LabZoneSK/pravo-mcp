// Formex 4 (EU Publications Office XML) -> provisions with stable ids. Articles split into paragraphs (PARAG), or into
// numbered points when an article has no paragraphs (e.g. definitions); annexes into chunks. Pure, no dependencies.

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
// Pure: Formex fragment -> plain text (quotes as „…“, list numbers kept, notes dropped).
export function text(xml) {
    return xml
        .replace(/<NOTE\b[\s\S]*?<\/NOTE>/g, '')
        .replace(/<QUOT\.START[^>]*\/>/g, '„').replace(/<QUOT\.END[^>]*\/>/g, '“')
        .replace(/<(NO\.P|NO\.PARAG)>([\s\S]*?)<\/\1>/g, '$2 ')
        .replace(/<\/(P|ALINEA|ITEM|NP|TXT|ROW|TITLE|TI|STI)>/g, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&(#\d+|[a-z]+);/g, (m, e) => (e[0] === '#' ? String.fromCodePoint(Number(e.slice(1))) : ENT[e] ?? m))
        .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{2,}/g, '\n').trim()
}

const first = (re, s) => re.exec(s)?.[1] ?? ''
const blocks = (tag, xml) => [...xml.matchAll(new RegExp(`<${tag}\\b([^>]*)>([\\s\\S]*?)<\\/${tag}>`, 'g'))].map((m) => ({ attrs: m[1], body: m[2] }))

// Pure: provisions of one act. act: {id}. Returns [{id, label, title, text}].
export function parseFormex(xml, act) {
    const out = []
    for (const a of blocks('ARTICLE', xml)) {
        const n = Number(first(/IDENTIFIER="(\d+)/, a.attrs))
        if (!n) continue
        const title = text(first(/<STI\.ART>([\s\S]*?)<\/STI\.ART>/, a.body))
        const parags = blocks('PARAG', a.body)
        if (parags.length) {
            for (const p of parags) {
                const k = Number(first(/IDENTIFIER="\d+\.(\d+)/, p.attrs))
                out.push({ id: `${act.id}:art${n}.par${k}`, label: `Čl. ${n} ods. ${k}`, title, text: text(p.body) })
            }
            continue
        }
        // No paragraphs: the intro plus one provision per top-level numbered point, else the whole article.
        const items = blocks('ITEM', a.body)
        const numbered = items.map((it) => ({ no: first(/<NO\.P>\s*\(?(\d+)[.)]?\s*<\/NO\.P>/, it.body), body: it.body })).filter((x) => x.no)
        if (numbered.length > 3) {
            for (const it of numbered) out.push({ id: `${act.id}:art${n}.pt${it.no}`, label: `Čl. ${n} bod ${it.no}`, title, text: text(it.body) })
        } else out.push({ id: `${act.id}:art${n}`, label: `Čl. ${n}`, title, text: text(a.body.replace(/<TI\.ART>[\s\S]*?<\/TI\.ART>|<STI\.ART>[\s\S]*?<\/STI\.ART>/g, '')) })
    }
    // Annexes: roman numeral from the title, text in chunks of about 1,500 characters at line breaks.
    for (const x of blocks('CONS\\.ANNEX', xml).concat(blocks('ANNEX', xml))) {
        const head = text(first(/<TITLE>([\s\S]*?)<\/TITLE>/, x.body))
        const roman = first(/PR[ÍI]LOHA\s+([IVXLC]+)/i, head) || String(out.length)
        const lines = text(x.body).split('\n')
        let chunk = [], c = 0
        const flush = () => { if (chunk.length) out.push({ id: `${act.id}:annex${roman}.c${++c}`, label: `Príloha ${roman} (časť ${c})`, title: head.split('\n').slice(0, 2).join(' – '), text: chunk.join('\n') }); chunk = [] }
        for (const l of lines) { chunk.push(l); if (chunk.join('\n').length > 1500) flush() }
        flush()
    }
    return out
}
