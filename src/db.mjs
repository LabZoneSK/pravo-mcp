// The local index: immutable versions of acts, their provisions and a diacritics-insensitive trigram full-text index
// (SQLite FTS5, built into Node). A version is identified by act@version+contenthash; stored text never changes, a
// corrected source becomes a new revision next to the old one.
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'

export const DB_PATH = process.env.PRAVO_DB ?? join(import.meta.dirname, '..', 'data', 'pravo.db')
const SCHEMA = 4 // PRAGMA user_version; 0 = v0.2.0 and older (tables acts, provisions, provisions_fts); 2 and 3 = without some COLUMNS

const DDL = `CREATE TABLE act_versions (vid TEXT PRIMARY KEY, seq INTEGER NOT NULL, act TEXT NOT NULL, version TEXT NOT NULL, title TEXT, short TEXT,
    effective_from TEXT, effective_to TEXT, published TEXT, url TEXT, binding_url TEXT, dates TEXT NOT NULL, source_hash TEXT, content_hash TEXT NOT NULL,
    provenance TEXT, coverage TEXT, listed INTEGER NOT NULL DEFAULT 1, indexed_at TEXT NOT NULL, checked_at TEXT);
CREATE TABLE version_provisions (rowid INTEGER PRIMARY KEY, vid TEXT NOT NULL REFERENCES act_versions(vid), id TEXT NOT NULL, label TEXT, title TEXT, text TEXT NOT NULL, UNIQUE (vid, id));
CREATE INDEX version_provisions_id ON version_provisions (id);
CREATE VIRTUAL TABLE version_fts USING fts5(label, title, text, content='version_provisions', content_rowid='rowid', tokenize='trigram remove_diacritics 1');
CREATE TRIGGER version_provisions_no_update BEFORE UPDATE ON version_provisions BEGIN SELECT RAISE(ABORT, 'provisions are immutable'); END;
CREATE TRIGGER version_provisions_no_delete BEFORE DELETE ON version_provisions BEGIN SELECT RAISE(ABORT, 'provisions are immutable'); END;`

// Columns added after format 2, by the format that brought them.
const COLUMNS = { 3: `ALTER TABLE act_versions ADD COLUMN domains TEXT NOT NULL DEFAULT '[]';
ALTER TABLE act_versions ADD COLUMN unsupported TEXT NOT NULL DEFAULT '[]';
ALTER TABLE version_provisions ADD COLUMN anchors TEXT;`, 4: 'ALTER TABLE version_provisions ADD COLUMN refs TEXT;' }

function transaction(db, fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
        fn()
        db.exec('COMMIT')
    } catch (err) {
        db.exec('ROLLBACK')
        throw err
    }
}

const userVersion = (db) => db.prepare('PRAGMA user_version').get().user_version

export function openDb(path = DB_PATH) {
    const db = new DatabaseSync(path)
    db.exec('PRAGMA busy_timeout = 10000')
    if (userVersion(db) > SCHEMA) throw new Error(`${path}: index format ${userVersion(db)} is newer than this pravo-mcp (${SCHEMA}); update pravo-mcp`)
    if (userVersion(db) < SCHEMA) transaction(db, () => {
        const from = userVersion(db)
        if (from === SCHEMA) return // another process was first
        if (from < 2) db.exec(DDL)
        for (const [format, sql] of Object.entries(COLUMNS)) if (from < format) db.exec(sql)
        // Older index: copy it in with unknown bounds; the old tables stay as they are.
        if (from < 2 && db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'acts'").get()) {
            for (const a of db.prepare('SELECT * FROM acts ORDER BY id').all()) {
                const provisions = db.prepare('SELECT id, label, title, text FROM provisions WHERE act = ? ORDER BY rowid').all(a.id)
                if (provisions.length) insert(db, { ...a, dates: JSON.parse(a.dates ?? '[]'), provenance: 'index v0.2.0 alebo starší', indexed_at: a.built_at, checked_at: a.built_at }, provisions)
            }
        }
        db.exec(`PRAGMA user_version = ${SCHEMA}`)
    })
    return db
}

const sha = (s) => createHash('sha256').update(s).digest('hex')

function insert(db, act, provisions) {
    if (!provisions.length) throw new Error(`${act.id}: no provisions`)
    const seen = new Set()
    for (const { id } of provisions) {
        if (seen.has(id)) throw new Error(`${act.id}: duplicate provision id ${id}`)
        seen.add(id)
    }
    const hash = sha(JSON.stringify(provisions.map((p) => [p.id, p.label, p.title, p.text, ...(p.anchors ? [p.anchors] : []), ...(p.refs ? [p.refs] : [])])))
    const vid = `${act.id}@${act.version}+${hash.slice(0, 12)}`
    const now = new Date().toISOString()
    const known = db.prepare('SELECT 1 FROM act_versions WHERE vid = ?').get(vid)
    // Same text again: only metadata (bounds, links, last check) is refreshed; indexed_at stays.
    db.prepare(`INSERT INTO act_versions (vid, seq, act, version, title, short, effective_from, effective_to, published, url, binding_url, dates, source_hash, content_hash, provenance, coverage, domains, unsupported, indexed_at, checked_at)
        VALUES (?, (SELECT coalesce(max(seq), 0) + 1 FROM act_versions), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (vid) DO UPDATE SET seq = excluded.seq, title = excluded.title, short = excluded.short, effective_from = excluded.effective_from, effective_to = excluded.effective_to,
            published = coalesce(excluded.published, published), url = excluded.url, binding_url = excluded.binding_url, dates = excluded.dates, source_hash = coalesce(source_hash, excluded.source_hash),
            provenance = excluded.provenance, coverage = excluded.coverage, domains = excluded.domains, unsupported = excluded.unsupported, listed = 1, checked_at = excluded.checked_at`)
        .run(vid, act.id, act.version, act.title ?? null, act.short ?? null, act.effective_from ?? null, act.effective_to ?? null, act.published ?? null, act.url ?? null, act.binding_url ?? act.url ?? null,
            JSON.stringify(act.dates ?? []), act.source_hash ?? null, hash, act.provenance ?? null, act.coverage ?? null, JSON.stringify(act.domains ?? []), JSON.stringify(act.unsupported ?? []), act.indexed_at ?? now, act.checked_at ?? now)
    if (known) return
    const ins = db.prepare('INSERT INTO version_provisions (vid, id, label, title, text, anchors, refs) VALUES (?, ?, ?, ?, ?, ?, ?)')
    const fts = db.prepare('INSERT INTO version_fts (rowid, label, title, text) VALUES (?, ?, ?, ?)')
    for (const p of provisions) fts.run(ins.run(vid, p.id, p.label, p.title, p.text, p.anchors ? JSON.stringify(p.anchors) : null, p.refs ? JSON.stringify(p.refs) : null).lastInsertRowid, p.label, p.title, p.text)
}

// Stores several versions of acts in one transaction: all or nothing. official: the source's current version list
// [{version, from, to}] of that one act; it updates the bounds of every indexed version and marks the ones it no longer has.
export function storeVersions(db, items, official) {
    transaction(db, () => {
        for (const { act, provisions } of items) insert(db, act, provisions)
        if (!official) return
        const act = items[0].act.id
        const now = new Date().toISOString()
        db.prepare('UPDATE act_versions SET listed = 0 WHERE act = ?').run(act)
        const upd = db.prepare('UPDATE act_versions SET listed = 1, effective_from = ?, effective_to = ?, checked_at = ? WHERE act = ? AND version = ?')
        for (const v of official) upd.run(v.from, v.to, now, act, v.version)
    })
}
export const storeAct = (db, act, provisions) => storeVersions(db, [{ act, provisions }])

// Pure: a real calendar date YYYY-MM-DD.
export function isoDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
    const d = new Date(`${s}T00:00:00Z`)
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s)
}
// Slovak law changes at midnight in Slovakia, whatever the time zone of this computer.
export const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bratislava' }).format(new Date())

// The newest revision of every version of an act, oldest version first.
export const versionsOf = (db, act) => db.prepare(`SELECT * FROM act_versions v WHERE act = ? AND seq = (SELECT max(seq) FROM act_versions WHERE act = v.act AND version = v.version)
    ORDER BY coalesce(effective_from, version)`).all(act)

const start = (v) => v.effective_from ?? (isoDate(v.version) ? v.version : '')
// Pure: how a version relates to a date. "effective" is about the version of the text, not about whom or what it applies to.
export function status(v, date) {
    if (!v.listed) return 'withdrawn'
    if (start(v) > date) return 'future'
    if (!v.effective_from) return 'unknown_bounds'
    return v.effective_to && v.effective_to < date ? 'historical' : 'effective'
}

// One version of an act, or {code} with the reason why there is none. Without asOf: the newest version not in the future.
// With asOf: only a version whose known bounds contain the date; never the nearest one.
export function pickVersion(db, act, { asOf, now = today() } = {}) {
    const versions = versionsOf(db, act)
    const usable = versions.filter((v) => v.listed)
    if (asOf === undefined) {
        const row = usable.filter((v) => start(v) <= now).at(-1)
        return row ? { row } : { code: 'no_coverage', versions }
    }
    const hits = usable.filter((v) => status(v, asOf) === 'effective')
    if (hits.length === 1) return { row: hits[0] }
    if (hits.length) return { code: 'ambiguous', versions: hits }
    return { code: usable.some((v) => status(v, asOf) === 'unknown_bounds') ? 'unknown_bounds' : 'no_coverage', versions }
}
export const actIds = (db) => db.prepare('SELECT DISTINCT act FROM act_versions ORDER BY act').all().map((r) => r.act)
// Version ids that undated answers use, one per act.
export const currentVids = (db, now) => actIds(db).map((id) => pickVersion(db, id, { now }).row?.vid).filter(Boolean)
