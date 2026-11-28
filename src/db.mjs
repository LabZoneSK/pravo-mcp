// The local index: provisions plus a diacritics-insensitive trigram full-text index (SQLite FTS5, built into Node).
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'

export const DB_PATH = process.env.PRAVO_DB ?? join(import.meta.dirname, '..', 'data', 'pravo.db')

export function openDb(path = DB_PATH) {
    const db = new DatabaseSync(path)
    db.exec(`CREATE TABLE IF NOT EXISTS acts (id TEXT PRIMARY KEY, title TEXT, short TEXT, version TEXT, url TEXT, binding_url TEXT, dates TEXT, built_at TEXT);
CREATE TABLE IF NOT EXISTS provisions (id TEXT PRIMARY KEY, act TEXT NOT NULL, label TEXT, title TEXT, text TEXT NOT NULL, url TEXT);
CREATE VIRTUAL TABLE IF NOT EXISTS provisions_fts USING fts5(id UNINDEXED, act UNINDEXED, label, title, text, tokenize='trigram remove_diacritics 1');`)
    return db
}

export function storeAct(db, act, provisions) {
    const ids = provisions.map((p) => p.id)
    const dup = ids.find((id, i) => ids.indexOf(id) !== i)
    if (dup) throw new Error(`${act.id}: duplicate provision id ${dup}`)
    db.exec('BEGIN')
    try {
        db.prepare('DELETE FROM provisions WHERE act = ?').run(act.id)
        db.prepare('DELETE FROM provisions_fts WHERE act = ?').run(act.id)
        db.prepare('INSERT OR REPLACE INTO acts (id, title, short, version, url, binding_url, dates, built_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
            .run(act.id, act.title, act.short, act.version, act.url, act.binding_url ?? act.url, JSON.stringify(act.dates ?? []), new Date().toISOString())
        const ins = db.prepare('INSERT OR REPLACE INTO provisions (id, act, label, title, text, url) VALUES (?, ?, ?, ?, ?, ?)')
        const fts = db.prepare('INSERT INTO provisions_fts (id, act, label, title, text) VALUES (?, ?, ?, ?, ?)')
        for (const p of provisions) {
            ins.run(p.id, act.id, p.label, p.title, p.text, act.url)
            fts.run(p.id, act.id, p.label, p.title, p.text)
        }
        db.exec('COMMIT')
    } catch (err) {
        db.exec('ROLLBACK')
        throw err
    }
}
