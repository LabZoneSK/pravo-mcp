# pravo-mcp

[![M8ven Score](https://m8ven.ai/badge/mcp/labzonesk-pravo-mcp-nqsn79?v=3eceeb543caa14e486e1eb21b16553ca)](https://m8ven.ai/mcp/labzonesk-pravo-mcp-nqsn79?s=readme)

Lokálny MCP server nad európskym a slovenským právom pre výrobcov: nariadenie o strojových zariadeniach, AI Act,
súvisiace slovenské predpisy a pilotne daň z príjmov a daň z finančných transakcií. Po slovensky, s citáciou článku a odseku. Beží na vašom počítači, bez cloudu.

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
| Zákon 595/2003 Z. z. o dani z príjmov (pilot) | static.slov-lex.sk | znenia od 1. 1. 2026, 31. 12. 2026 a 1. 1. 2027 |
| Zákon 279/2024 Z. z. o dani z finančných transakcií (pilot) | static.slov-lex.sk | znenia od 30. 6. 2025, 1. 1. 2026 a 17. 12. 2026 |

Daňové predpisy sú v indexe zostavenom cez `npm run build`; vydanie v0.2.0 ich neobsahuje.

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

## Znenia a dátumy

Index drží viac znení toho istého predpisu vedľa seba a uložený text nikdy nemení ani nemaže. `list_acts`, `search_law`,
`get_provision`, `get_article` a `cite` prijímajú nepovinné `as_of` (RRRR-MM-DD). Jedna odpoveď o predpise nikdy nemieša znenia.

- **Bez `as_of`:** najnovšie znenie v indexe, ktoré už nadobudlo účinnosť (podľa slovenského času). Budúce znenie sa
  použije až odo dňa účinnosti; dovtedy je len v `list_acts` → `versions` so stavom `future`.
- **S `as_of`:** len znenie, ktorého známe obdobie účinnosti obsahuje daný deň (vrátane krajných dní). Inak chyba s kódom,
  nikdy nie najbližšie iné znenie. `search_law` bez `act` vypíše takéto predpisy v `unavailable`.
- **`citation`** (napr. `sk-2018-56@2026-05-30+047a2fab4561:§2.ods1`) určuje presné znenie vrátane odtlačku textu. Prijmú ju
  `cite`, `get_provision` a `get_article` aj po obnovení indexu. Doterajšie `id` (`sk-2018-56:§2.ods1`) platia ďalej.
  `search_law` prijme v `act` aj `version_id`.

| Kód | Význam |
|---|---|
| `invalid_date` | `as_of` nie je existujúci dátum |
| `no_coverage` | index nemá znenie k danému dňu |
| `unknown_bounds` | znenie v indexe je, ale jeho obdobie účinnosti nie je známe |
| `ambiguous` | dňu vyhovuje viac znení |
| `not_in_version` | ustanovenie v danom znení nie je; `in_versions` vymenuje znenia, ktoré ho majú |
| `unknown_version`, `version_mismatch` | presné znenie nie je v indexe, alebo nezodpovedá `as_of` |

`status`: `effective`, `historical`, `future`, `unknown_bounds`, `superseded` (zdroj text toho istého znenia opravil),
`withdrawn` (oficiálny zoznam znenie už neuvádza). Rozlišujte `published` (vyhlásenie), `version` (konsolidácia),
`effective_from`/`effective_to` (účinnosť znenia; `null` v `effective_to` = koniec nie je známy) a `dates`/`applies_from`
(uplatňovanie jednotlivých častí). `checked_at` je posledné overenie zdroja; na neskorší dátum upozorní `warning`.

Obmedzenia: znenia predpisov EÚ majú vždy `unknown_bounds` (konsolidácia nedokazuje účinnosť), takže s `as_of` sa necitujú;
použite otázku bez dátumu alebo `version_id` a `applies_from`.
Účinnosť znenia nehovorí, či sa ustanovenie na váš prípad vzťahuje; prechodné ustanovenia treba čítať. Povinnosti podľa rolí
sú len k aktuálnemu zneniu; tie, ktorých úryvok v ňom už nie je, sa nevracajú a počíta ich `outdated`.

## Oblasti a slovenské predpisy

`list_acts` a `search_law` prijímajú nepovinné `domain` (napr. `dane`, `bezpečnosť výrobkov`; bez ohľadu na diakritiku), aj spolu s `act`.
Bez neho sa hľadá v celom indexe. Predpis môže mať viac oblastí (`domains`).

Id v slovenských predpisoch: `§4.ods2` (paragraf a odsek), `§4.ods2.pismu`, `§4.ods1.pisma.bod3` (písmeno, bod), `cl4` (článok),
`priloha2` (príloha), `pozn27a` (poznámka pod čiarou; v texte je ako `27a)`). Písmeno a bod vrátia presné znenie a v `within` celý
odsek, lebo úvodná veta alebo výnimka z neho môže meniť význam. `search_law` v `match` ukáže písmeno, ktoré otázke zodpovedá najviac.

Čo index nemá:

- **Prílohy, ktoré sú len v PDF.** Pri 595/2003 je to príloha č. 1 (zaradenie majetku do odpisových skupín) a č. 3. `get_provision`
  a `cite` vrátia kód `unsupported` s odkazom na PDF; `search_law` ich pri nájdenom predpise vypíše v `coverage_gaps`.
- Názvy častí zákona, úvodná veta a podpisy. Poznámky, na ktoré už žiadny text neodkazuje, sa vynechávajú; záväzné PDF ich nemá.
- Iné znenia než v tabuľke (ďalšie cez `npm run build -- sk-2003-595@RRRR-MM-DD`) a usmernenia finančnej správy.
- Vyhľadávanie je podľa slov, nie významu: iný výraz pre tú istú vec nenájde. Prázdny výsledok nie je dôkaz, že úprava neexistuje.

Overenie pilotu: `node eval/tax-pilot.mjs` (25 zmrazených prípadov), s `--pdf` aj porovnanie všetkých daňových ustanovení so záväznými
PDF. Výsledky a postup: [`eval/README.md`](eval/README.md#daňový-pilot). Overuje sa citácia a vyhľadanie, nie výklad daní.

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

Ďalšie znenie slovenského predpisu z oficiálneho zoznamu (minulé aj budúce) pridáte výslovne; archív sa nesťahuje sám:

```bash
npm run build -- sk-2018-56@2026-01-01 sk-2018-56@2027-01-01
```

Každý predpis sa ukladá naraz, až keď sa všetko stiahlo a overilo. Pri chybe ostáva jeho predošlý index a build skončí kódom 1.

**Index z v0.2.0:** pri prvom otvorení sa doň doplnia nové tabuľky (súbor musí byť zapisovateľný); staré tabuľky ani povinnosti
sa nemenia. Obdobia účinnosti sú neznáme, kým nespustíte `npm run build`. Opačne to neplatí: index postavený nanovo
staršia verzia pravo-mcp neprečíta (javí sa jej prázdny), preto aktualizujte najprv kód.

Novšie znenie? `npm run check` porovná index s Cellarom (posledná konsolidácia a zmeny po nej) a so Slov-lex;
ak je niečo novšie, zmenilo sa obdobie účinnosti alebo kontrola zlyhala, vypíše to a skončí kódom 1 (vhodné pre cron alebo CI).
Budúce znenia mimo indexu len vypíše.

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
Slov-lex; two Slovak tax acts, 595/2003 and 279/2024, as a pilot), are parsed into provisions with stable ids (`eu-2024-1689:art4.par1`, `sk-2018-56:§2.ods1`) and indexed in
SQLite FTS5 (diacritics-insensitive). Tools: `list_acts`, `search_law`, `get_provision`, `get_article`, `applies_from`,
`cite`, `obligations_by_role` (duties per role, extracted by a local model, each quote verified verbatim against the text). A prebuilt index (`pravo.db.gz`) is attached to each release; `npm run check` reports newer consolidations, amending acts and Slov-lex versions (exit 1). Several versions of an act coexist and are never overwritten. Optional `as_of` (YYYY-MM-DD) on `list_acts`, `search_law`, `get_provision`, `get_article` and `cite` returns only the version whose known bounds contain that date, otherwise an error `code`, never a substitute; `citation` pins the exact text and stays checkable after a refresh. EU consolidations have unknown bounds, so dated requests decline them. `domain` filters `list_acts` and `search_law`; annexes published only as PDF answer `unsupported` with a link. Add a Slovak version with `npm run build -- sk-2018-56@2026-01-01`. Assistants should verify every citation with `cite` before answering. Not legal advice.

Built by [LabZone](https://www.labzone.tech) — AI on your documents and data, local when it must be.
