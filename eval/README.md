# Gap report eval (lab v2)

Can local Qwen with pravo-mcp tell which requirements of the Machinery Regulation (EU) 2023/1230 one technical file
covers, with quotes, as well as an expert can? The regulation applies from 20 Jan 2027 (`eu-2023-1230:art54`).

## What is checked

`checklist-eu-2023-1230.csv` holds 70 requirements that a document can satisfy, split word for word from the law (`npm run -s checklist`):

| Document | Source | Rows |
|---|---|---|
| technical documentation | Annex IV part A a)–o) | 15 |
| risk assessment | Annex III general principles 1 a)–e) | 5 |
| EU declaration of conformity | Annex V part A 1–10 | 10 |
| instructions | Annex III 1.7.4.1 a)–b), 1.7.4.2 a)–x), art 10(7), art 10(8) | 35 |
| marking (nameplate) | Annex III 1.7.3 | 5 |

The list is not built from the 146 manufacturer obligations in `obligations_by_role`. Those mix:
- duties a file can't show (complaints register, cooperating with authorities, keeping records for 10 years);
- design requirements a file can only claim (for example, emergency stop behaviour in Annex III 1.2.4.3);
- duties for partly completed machinery (art 11);
- sentence fragments.

The extraction also skipped the content lists that matter most here (Annex IV A, Annex V A, Annex III 1.7.4.2). See *Known gaps*.

## Verdicts

Each row gets one verdict:
- `covered`: needs a word-for-word quote from the customer document, checked like `verified()` in `src/obligations.mjs`. A `covered` verdict without a matching quote counts as `missing`.
- `missing`
- `not_applicable`: for conditional rows, for example Annex V A 3 (lifting machinery installed on site) or 1.7.4.2 w) (non-ionising radiation).
- `not_checkable`: a document can't settle it, for example 1.7.3 row 1 (the marking is indelible).

## Test set

1. One realistic technical file (instructions, risk assessment, DoC, nameplate photo). It must not be fictional.
2. The expert plants 10 gaps in a copy, picked before anyone writes the prompt, and keeps them secret from the prompt author:
   - 4 removals (for example 1.7.4.2 l) residual risks, IV A g) test reports);
   - 3 subtle ones: the DoC still cites 2006/42/ES (V A 6), noise values without uncertainty (1.7.4.2 u), digital instructions with no note on how to access them (art 10(7) a));
   - 3 rows that are present but wrong: a different model in the DoC than in the instructions (V A 1, art 10(7)), the authorised representative missing where one exists, standards listed without dates (V A 7).
3. The expert labels all 70 rows on both copies, about 2 hours. Labels go into the `expert_verdict` and `expert_quote` columns.

## Metrics

| Metric | Target |
|---|---|
| false `covered` (says covered, expert says missing) | 0 on planted gaps, ≤ 5% overall |
| planted gaps found | ≥ 8 / 10 |
| agreement with expert, 4 verdicts | ≥ 90 %, reported with its 95% Wilson interval (90 % on n = 70 is 81–95 %) |
| time per file, local Qwen | ≤ 1 h |
| same, one cloud model | for comparison: agreement, time, cost |

Stop or rethink if false `covered` is above 10% or fewer than 6 planted gaps are found.

## Wording

The report lists *requirements for which no matching text was found in the file*, each with its id and a quote of the law.
It doesn't say the product complies or doesn't. It isn't legal advice. Dates and binding texts come from `binding_url`.

## Known gaps before the run

- 4 provisions of 2023/1230 never got extracted, probably because the model call failed: `annexIII.B`, `annexIII.1.7.4.2`, `annexIII.3.6.1`, `annexVII.7`.
  On the machine with Ollama, `npm run obligations -- --act eu-2023-1230` re-runs only those.
- `DUTY` in `src/obligations.mjs` doesn't match "obsahuje" or "zahŕňa", so content lists (what a document *contains*) never go to the model.
  That doesn't matter for this eval, which uses the checklist, but `obligations_by_role` undercounts them.

## Citácie a vyhľadávanie

Slovenské obchodné, daňové a účtovné právo: správny text správneho znenia, alebo výslovné odmietnutie. Nehodnotí sa výklad ani uplatnenie.

```bash
npm run build
node eval/citations.mjs --pdf     # --pdf [id predpisu ...] sťahuje záväzné PDF a potrebuje pdftotext (poppler)
```

- `tax-pilot.json`, 25 prípadov (595/2003, 279/2024). Po pridaní DPH a daňového poriadku do oblasti `dane` sa v troch rozšíril zoznam prípustných predpisov.
- `business-law.json`, 31 prípadov: deň pred zmenou a deň zmeny, vložené, vypustené a budúce ustanovenia, stará citácia, chýbajúce pokrytie,
  neznámy predpis, neúplná príloha, šesť predpisov k jednému dňu, odkazy medzi predpismi a hľadanie naprieč nimi.

Výsledok 28. 12. 2026:

| Kontrola | Výsledok |
|---|---|
| Prípady | 56/56; citácie s nesprávnym dátumom 0, vymyslený text 0 |
| Očakávané texty nájdené v záväznom PDF | 32/32 |
| Ustanovenia oproti PDF (8 slovenských predpisov, 24 znení, úseky po 60 znakoch) | 238 235 úsekov: 236 846 nájdených, 1 385 rozdelených koncom strany alebo bunkou, 4 nenájdené |
| Odkazy v aktuálnych zneniach šiestich predpisov | 8 899: 7 328 v indexe, 1 515 do predpisov mimo indexu, 30 nerozlíšených, 23 na prílohy v PDF, 3 na zaniknutý cieľ |

Štyri nenájdené úseky sú v jednej tabuľke (595/2003 § 30e ods. 1), ktorej bunky PDF zalamuje v inom poradí.

**Prvé behy.** Pilot 20/22: jeden prípad bol zle označený, druhý odhalil, že výnimka v dlhom odseku sa vo vyhľadávaní stratí; z troch doplnených
dva zlyhali na inom tvare slova. Druhý súbor 29/31: chýbal kód `unknown_act` a otázka na DPH nenašla § 4 zákona o DPH, lebo ten píše len
„daň“. Opravil sa server, nie prípady. Vyhľadávanie sa teda na týchto prípadoch ladilo, nie je to nezávislý odhad úspešnosti.

Pokrytie (počet ustanovení v znení):

| Predpis | Znenia | Len v PDF |
|---|---|---|
| 513/1991 | 1. 10. 2025 – 9. 1. 2026: 2 244; do 16. 8. 2026: 2 246; do 16. 12. 2026: 2 233; do 31. 3. 2027: 2 234; ďalej: 2 243 | – |
| 595/2003 | 1. 1. – 30. 12. 2026: 1 620; 31. 12. 2026: 1 622; ďalej: 1 646 | prílohy 1, 3 |
| 222/2004 | 1. 1. – 18. 12. 2026: 1 187; do 31. 12. 2026: 1 190; do 30. 6. 2028: 1 228 | prílohy 7, 7a; tlačivá v 2, 3, 4 |
| 431/2002 | 1. 1. – 3. 2. 2026: 680; do 31. 5. 2026: 679; do 31. 12. 2026: 680; ďalej: 693 | – |
| 563/2009 | 1. 1. – 31. 8. 2026: 1 102; do 18. 12. 2026: 1 105; do 31. 12. 2026: 1 105; ďalej: 1 108 | – |
| 279/2024 | 30. 6. – 31. 12. 2025: 111; do 16. 12. 2026: 113; ďalej: 114 | – |

Mimo indexu sú aj uzákonené znenia DPH od 1. 7. 2028 a 1. 7. 2030; `npm run check` ich vypíše.

**Zatiaľ chýba:** kontrola prípadov advokátom alebo daňovým poradcom. Očakávané texty sú overené len strojovo voči PDF.
