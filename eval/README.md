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

## Daňový pilot

Zákony 595/2003 a 279/2024 Z. z.: správny text správneho znenia, alebo výslovné odmietnutie. Nehodnotí sa výklad ani uplatnenie na daňovníka.

```bash
npm run build -- sk-2003-595 sk-2024-279
node eval/tax-pilot.mjs --pdf     # --pdf sťahuje záväzné PDF a potrebuje pdftotext (poppler)
```

`tax-pilot.json` má 25 prípadov s dátumom zmrazenia: zmenené, vložené a zrušené ustanovenia, jednodňové a budúce znenie, prechodné
ustanovenia, výnimky v písmenách, body, krížový odkaz, tabuľka, chýbajúce pokrytie, neplatný dátum a hľadanie v oblasti aj naprieč nimi.

Výsledok 28. 12. 2026:

| Kontrola | Výsledok |
|---|---|
| Prípady | 25/25; citácie s nesprávnym dátumom 0, vymyslený text 0 |
| Z toho odmietnutia (správne bez textu) | 6: mimo pokrytia 1, ustanovenie v znení nie je 3, len v PDF 1, neplatný dátum 1 |
| Očakávané texty nájdené v záväznom PDF | 18/18 |
| Všetky ustanovenia oproti PDF (6 znení, úseky po 60 znakoch) | 64 868 úsekov: 64 299 nájdených, 565 rozdelených koncom strany alebo bunkou, 4 nenájdené |

Štyri nenájdené úseky sú v jednej tabuľke (595/2003 § 30e ods. 1), ktorej bunky PDF zalamuje v inom poradí. Opačným smerom (riadky PDF,
ktoré index nemá) chýbali len názvy častí, úvodná veta, tiráž a prílohy č. 1 a 3, ktoré index hlási ako `unsupported`.

Prvý beh mal 20/22. Jeden prípad bol zle označený (zákon 56/2018 pri otázke na stroje, správne je 436/2008), druhý odhalil chybu: výnimka
v dlhom § 4 ods. 2 zákona 279/2024 sa vo vyhľadávaní stratila. Z troch doplnených prípadov dva zlyhali na inom tvare slova. Opravilo sa
poradie výsledkov, nie prípady; jeden očakávaný úryvok sa skrátil, lebo ho v PDF delí koniec strany. Vyhľadávanie sa teda na týchto
prípadoch ladilo, nie je to nezávislý odhad úspešnosti.

**Zatiaľ chýba:** kontrola prípadov odborníkom (daňový poradca). Očakávané texty sú overené len strojovo voči PDF.
