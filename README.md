# pravo-mcp

[![M8ven Score](https://m8ven.ai/badge/mcp/labzonesk-pravo-mcp-nqsn79?v=3eceeb543caa14e486e1eb21b16553ca)](https://m8ven.ai/mcp/labzonesk-pravo-mcp-nqsn79?s=readme)

Lokálny MCP server nad európskym a slovenským právom pre výrobcov: nariadenie o strojových zariadeniach, AI Act
a súvisiace slovenské predpisy. Po slovensky, s citáciou článku a odseku. Beží na vašom počítači, bez cloudu.

*A local MCP server over EU and Slovak law for manufacturers (Machinery Regulation, AI Act, Slovak product acts),
in Slovak, with article- and paragraph-level citations. Runs on your machine. English below.*

> **Nie je to právne poradenstvo.** Konsolidované znenia sú informatívne; záväzné je znenie v Úradnom vestníku EÚ
> a v Zbierke zákonov SR. Každá odpoveď nesie odkaz na záväzný zdroj.

## Čo obsahuje (v0.2)

| Predpis | Zdroj | Verzia |
|---|---|---|
| Nariadenie (EÚ) 2023/1230 o strojových zariadeniach | Úrad pre publikácie EÚ (Cellar), Formex, SK | konsolidované 27. 7. 2026 |
| Nariadenie (EÚ) 2024/1689 o umelej inteligencii (AI Act) po zmene 2026/1744 | Cellar, Formex, SK | konsolidované 27. 7. 2026 |
| Zákon 56/2018 Z. z. o posudzovaní zhody výrobku | static.slov-lex.sk | posledná platná verzia pri zostavení |
| Nariadenie vlády 436/2008 Z. z. o strojových zariadeniach | static.slov-lex.sk | posledná platná verzia pri zostavení |
| Zákon 83/2025 Z. z. o všeobecnej bezpečnosti výrobkov | static.slov-lex.sk | posledná platná verzia pri zostavení |

Kľúčové dátumy: nariadenie o strojových zariadeniach sa uplatňuje od **20. 1. 2027** (čl. 54, niektoré články skôr);
AI Act: čl. 4 gramotnosť od 2. 2. 2025, vysokorizikové systémy podľa prílohy III od 2. 12. 2027 a podľa prílohy I
od 2. 8. 2028 (čl. 113 v znení 2026/1744). Nástroj `applies_from` ich vracia s id ustanovenia ako zdrojom.

## Nástroje

| Nástroj | Čo robí |
|---|---|
| `list_acts` | Predpisy v indexe, verzie, zdroje, kľúčové dátumy |
| `search_law` | Fulltext bez ohľadu na diakritiku; id, označenie (Čl./§, ods.), nadpis, úryvok |
| `get_provision` | Úplné znenie ustanovenia, napr. `eu-2024-1689:art4.par1`, `sk-2018-56:§2.ods1` |
| `get_article` | Všetky odseky článku, paragrafu alebo bodu prílohy, napr. `eu-2023-1230:art10`, `eu-2023-1230:annexIII.1.7.4` |
| `applies_from` | Od kedy sa čo uplatňuje, voliteľne za rok |
| `cite` | Overí citácie pred odpoveďou (neexistujúce id vráti `ok: false`) |
| `obligations_by_role` | Povinnosti pre rolu (výrobca, dovozca, distribútor, poskytovateľ AI, nasadzujúci subjekt…), každá s doslovným úryvkom a id ustanovenia. Index z vydania ich obsahuje |

Server je len na čítanie, nerobí žiadne sieťové volania a odpovedá iba z lokálneho indexu.

## Inštalácia

Potrebujete Node.js 22.13+ a `unzip`. Bez ďalších závislostí.

Najrýchlejšie: hotový index z [posledného vydania](https://github.com/LabZoneSK/pravo-mcp/releases/latest)
(texty aj povinnosti podľa rolí, overené doslovne voči textu):

```bash
git clone https://github.com/LabZoneSK/pravo-mcp && cd pravo-mcp
mkdir -p data && curl -L https://github.com/LabZoneSK/pravo-mcp/releases/latest/download/pravo.db.gz | gunzip > data/pravo.db
npm test
```

Alebo si index postavte sami z oficiálnych zdrojov:

```bash
npm run build      # stiahne oficiálne texty a postaví data/pravo.db (cca 1 minúta)
npm test
# voliteľne: povinnosti podľa rolí lokálnym modelom (Ollama), úryvky overené doslovne voči textu
OLLAMA_URL=http://localhost:11434 PRAVO_MODEL=qwen3.6:35b npm run obligations
```

Novšie znenie? `npm run check` porovná index s Cellarom (posledná konsolidácia a zmeny po nej) a so Slov-lex;
ak je niečo novšie, vypíše to a skončí kódom 1 (vhodné pre cron alebo CI).

Konfigurácia MCP klienta (Claude Desktop, Cursor a pod.):

```json
{ "mcpServers": { "pravo": { "command": "node", "args": ["/cesta/k/pravo-mcp/src/server.mjs"] } } }
```

Ukážka na troch fiktívnych dokumentoch výrobcu: [`demo/`](demo/) („ktoré moje dokumenty sa menia s novým nariadením?“).

Príklady otázok: *„Aké povinnosti má výrobca strojového zariadenia podľa nového nariadenia a od kedy?“*,
*„Čo musí obsahovať návod na použitie?“*, *„Čo musí firma, ktorá používa ChatGPT, urobiť podľa AI Act?“*

## Zdroje a licencie

- EÚ: texty sťahujeme z Úradu pre publikácie EÚ cez Cellar (content negotiation, Formex 4 v slovenčine), nie
  zo stránky eur-lex.europa.eu. Opätovné použitie dovoľuje rozhodnutie Komisie 2011/833/EÚ. Konsolidované znenia nemajú
  právne účinky.
- SK: static.slov-lex.sk (robots.txt dovoľuje všetko). Text právneho predpisu nie je predmetom autorského práva
  (§ 5 písm. b) zákona 185/2015 Z. z.). HTML je informatívne, záväzné je PDF (`binding_url`).
- Kód: MIT, © 2026 LabZone s.r.o.

## English

A read-only, local MCP server (stdio) over the Machinery Regulation (EU) 2023/1230, the AI Act (EU) 2024/1689 as
amended by 2026/1744, and three Slovak acts. Texts come from official sources (EU Publications Office Cellar in Formex,
Slov-lex), are parsed into provisions with stable ids (`eu-2024-1689:art4.par1`, `sk-2018-56:§2.ods1`) and indexed in
SQLite FTS5 (diacritics-insensitive). Tools: `list_acts`, `search_law`, `get_provision`, `get_article`, `applies_from`,
`cite`, `obligations_by_role` (duties per role, extracted by a local model, each quote verified verbatim against the text). A prebuilt index (`pravo.db.gz`) is attached to each release; `npm run check` reports newer consolidations, amending acts and Slov-lex versions (exit 1). Assistants should verify every citation with `cite` before answering. Not legal advice.

Built by [LabZone](https://www.labzone.tech) — AI on your documents and data, local when it must be.
