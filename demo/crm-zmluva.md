# Ukážka: fakty z CRM, zmluva a verejné predpisy

Návrh neskoršieho **lokálneho** použitia, nie integrácia. pravo-mcp sa na CRM ani na databázu zmlúv nepripája a žiadne interné údaje
doň nejdú: asistent si z vlastných nástrojov vezme fakty, z pravo-mcp verejný text zákona. Firmy, sumy aj zmluva sú **vymyslené**.

> Nie je to právne poradenstvo ani daňové poradenstvo. Ukážku neoveril advokát ani daňový poradca. Pred akýmkoľvek krokom (úhrada,
> zaúčtovanie, podanie) musí výklad a použitie posúdiť odborník.

| Zdroj | Vymyslený fakt |
|---|---|
| CRM | Vzorová Dielňa s. r. o. dodala 15. 9. 2026 službu firme Skúšobný Odberateľ s. r. o. za 10 000 eur bez DPH |
| Zmluva | Splatnosť 90 dní od doručenia faktúry; úrok z omeškania nie je dohodnutý |
| CRM | Spoločník plánuje v ten istý mesiac previesť obchodný podiel |

**Otázka pre asistenta:**

> K 15. 9. 2026 vypíš, ktoré ustanovenia sa týkajú splatnosti, faktúry, účtovného dokladu, platby z účtu a prevodu podielu. Použi
> `as_of: "2026-09-15"` vo všetkých volaniach, každé id over cez `cite` a uveď `citation`. Čo index nemá, napíš.

| Téma | Čo hovorí text zákona k 15. 9. 2026 | Ustanovenie | Čo musí posúdiť odborník |
|---|---|---|---|
| Splatnosť | Dohodnutá lehota nesmie presiahnuť 60 dní; dlhšia len pri výslovnej dohode, ktorá nie je v hrubom nepomere k právam a povinnostiam zo vzťahu | `sk-1991-513:§340a.ods1` | či dohoda o 90 dňoch obstojí |
| Omeškanie | Právo na úroky z omeškania | `sk-1991-513:§369` | sadzba, ak nie je v zmluve; vykonávací predpis v indexe nie je |
| Faktúra | Vyhotoviť do 15 dní | `sk-2004-222:§73.ods1` | ktoré písmeno sa použije |
| Účtovný doklad | Povinné náležitosti | `sk-2002-431:§10.ods1` | úplnosť konkrétneho dokladu |
| Platba z účtu | Kto je daňovník, základ a sadzba dane z finančných transakcií | `sk-2024-279:§3.ods1`, `§5.ods1`, `§6.ods1` | či ide o výnimku podľa `§4.ods2` |
| Prevod podielu | Notárska zápisnica alebo zmluva autorizovaná advokátom; do 16. 8. 2026 stačili osvedčené podpisy | `sk-1991-513:§115.ods4` | ktoré znenie platí pre konkrétny prevod |

Posledný riadok ukazuje, prečo sa pýtať s dátumom: to isté id má k 16. 8. a k 17. 8. 2026 iný text. pravo-mcp nič nepočíta, nepodáva
ani nezapisuje.
