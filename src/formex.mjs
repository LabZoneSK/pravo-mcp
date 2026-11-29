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
// Pure: Formex identifier part -> citation form: "004A" -> "4a", "001" -> "1" (inserted articles/paragraphs keep their letter).
export const ident = (s) => (s ?? '').replace(/^0+(?=\d)/, '').toLowerCase()
// Pure: top-level <tag> blocks only, nesting-aware (a definition's own a)/b) list stays inside its point).
const topBlocks = (tag, xml) => {
    const out = [], re = new RegExp(`<(/?)${tag}\\b([^>]*)>`, 'g')
    let depth = 0, start = 0, attrs = ''
    for (const m of xml.matchAll(re)) {
        if (!m[1]) { if (depth++ === 0) { start = m.index + m[0].length; attrs = m[2] } }
        else if (--depth === 0) out.push({ attrs, body: xml.slice(start, m.index) })
    }
    return out
}
const blocks = (tag, xml) => [...xml.matchAll(new RegExp(`<${tag}\\b([^>]*)>([\\s\\S]*?)<\\/${tag}>`, 'g'))].map((m) => ({ attrs: m[1], body: m[2] }))

// Pure: provisions of one act. act: {id}. Returns [{id, label, title, text}].
export function parseFormex(xml, act) {
    const out = []
    for (const a of blocks('ARTICLE', xml)) {
        const n = ident(first(/IDENTIFIER="([^".]+)/, a.attrs))
        if (!n) continue
        const title = text(first(/<STI\.ART>([\s\S]*?)<\/STI\.ART>/, a.body))
        // Only the article's own paragraphs: amending articles quote paragraphs of other acts (e.g. AI Act art. 108).
        const raw = first(/IDENTIFIER="([^".]+)/, a.attrs)
        const parags = blocks('PARAG', a.body).filter((p) => first(/IDENTIFIER="([^".]+)\./, p.attrs) === raw)
        if (parags.length) {
            for (const p of parags) {
                const k = ident(first(/IDENTIFIER="[^".]+\.([^"]+)"/, p.attrs))
                out.push({ id: `${act.id}:art${n}.par${k}`, label: `Čl. ${n} ods. ${k}`, title, text: text(p.body) })
            }
            continue
        }
        // No paragraphs: the intro plus one provision per top-level numbered point, else the whole article.
        const items = topBlocks('ITEM', a.body)
        const numbered = items.map((it) => ({ no: first(/<NO\.P>\s*\(?(\d+)[.)]?\s*<\/NO\.P>/, it.body), body: it.body })).filter((x) => x.no)
        if (numbered.length > 3) {
            for (const it of numbered) out.push({ id: `${act.id}:art${n}.pt${it.no}`, label: `Čl. ${n} bod ${it.no}`, title, text: text(it.body) })
        } else out.push({ id: `${act.id}:art${n}`, label: `Čl. ${n}`, title, text: text(a.body.replace(/<TI\.ART>[\s\S]*?<\/TI\.ART>|<STI\.ART>[\s\S]*?<\/STI\.ART>/g, '')) })
    }
    // Annexes: split at every heading group (GR.SEQ) and named by its own number, e.g. annexIII.1.7.4.2 = "Príloha III
    // bod 1.7.4.2"; text before the first heading is the annex intro. Long sections are split into parts at line breaks.
    for (const x of blocks('CONS\\.ANNEX', xml).concat(blocks('ANNEX', xml))) {
        const head = text(first(/<TITLE>([\s\S]*?)<\/TITLE>/, x.body))
        const roman = first(/PR[ÍI]LOHA\s+([IVXLC]+)/i, head) || String(out.length)
        const annexTitle = head.split('\n').slice(0, 2).join(' – ')
        const starts = [...x.body.matchAll(/<GR\.SEQ\b[^>]*>/g)].map((m) => m.index)
        const seen = new Map()
        const push = (key, label, title, body) => {
            const lines = text(body).split('\n').filter(Boolean)
            if (!lines.length) return
            const n = (seen.get(key) ?? 0) + 1
            seen.set(key, n)
            const id = `${act.id}:annex${roman}${key ? `.${key}` : ''}${n > 1 ? `~${n}` : ''}`
            let chunk = [], part = 0
            const flush = () => {
                if (!chunk.length) return
                part += 1
                out.push({ id: part > 1 ? `${id}.p${part}` : id, label: part > 1 ? `${label} (časť ${part})` : label, title, text: chunk.join('\n') })
                chunk = []
            }
            for (const l of lines) { chunk.push(l); if (chunk.join('\n').length > 3500) flush() }
            flush()
        }
        const bodyStart = x.body.indexOf('</TITLE>') + 8
        // Split text at top-level numbered lines "1.", "2.", … (AI Act Annex III, untitled lists such as Annex II).
        const numbered = (body, title) => {
            const sections = [{ num: '', lines: [] }]
            for (const l of text(body).split('\n')) {
                const m = /^(\d+)\.\s?(?!\d)/.exec(l)
                if (m && Number(m[1]) === (Number(sections.at(-1).num) || 0) + 1) sections.push({ num: m[1], lines: [] })
                sections.at(-1).lines.push(l)
            }
            for (const s of sections) push(s.num, s.num ? `Príloha ${roman} bod ${s.num}` : `Príloha ${roman}`, title, s.lines.join('\n'))
            return sections.length
        }
        if (!starts.length) { numbered(x.body.slice(bodyStart), annexTitle); continue }
        push('', `Príloha ${roman}`, annexTitle, x.body.slice(bodyStart, starts[0] ?? x.body.length))
        starts.forEach((s, i) => {
            const seg = x.body.slice(s, starts[i + 1] ?? x.body.length)
            const ti = first(/^<GR\.SEQ\b[^>]*>\s*<TITLE>([\s\S]*?)<\/TITLE>/, seg)
            const body = seg.replace(/^<GR\.SEQ\b[^>]*>\s*<TITLE>[\s\S]*?<\/TITLE>/, '')
            const tnum = first(/<NO\.P>\s*([^<]+?)\s*<\/NO\.P>/, ti) || first(/<NO\.GR\.SEQ>\s*([^<]+?)\s*<\/NO\.GR\.SEQ>/, ti)
                || first(/(?:ČASŤ|ODDIEL|KAPITOLA)\s+([A-Z0-9]+)/i, text(ti))
            // A heading without a number over a list "1. … 2. …" (Annex II): one provision per point.
            if (!tnum && ['1', '2'].every((n) => text(body).split('\n').some((l) => new RegExp(`^${n}\\.\\s?(?!\\d)`).test(l)))) {
                const intro = text(ti).replace(/\n/g, ' ')
                numbered(body, intro ? `${annexTitle}: ${intro}`.slice(0, 300) : annexTitle); return
            }
            // No heading number: take the number the text starts with ("4.1.1. Na účely …").
            const num = (tnum || first(/^(\d+(?:\.\d+)*)\.(?!\d)/, text(body))).replace(/\.$/, '')
            const key = num.replace(/\s+/g, '').replace(/[^\p{L}\p{N}.]/gu, '') || `s${i + 1}`
            const heading = text(ti).replace(/\n/g, ' ')
            push(key, num ? `Príloha ${roman} ${/^[A-Z]$/.test(num) ? "časť" : "bod"} ${num}` : `Príloha ${roman}`, `${annexTitle}: ${heading}`.slice(0, 300), body)
        })
    }
    return out
}
