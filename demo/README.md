# Ukážka: ktoré moje dokumenty sa menia s novým nariadením o strojových zariadeniach?

Tri **fiktívne** dokumenty výrobcu paletizačnej linky (firma, výrobok ani osoby neexistujú) v [`dokumenty/`](dokumenty/).
Asistent s pravo-mcp ich prečíta a ku každému nájde ustanovenia, ktoré sa ho týkajú, s id a odkazom na zdroj.

**Otázka pre asistenta (Claude Code, Claude Desktop, Cursor…):**

> Prečítaj dokumenty v `demo/dokumenty/`. Výrobok uvedieme na trh vo februári 2027. Ktoré dokumenty musíme zmeniť
> podľa nariadenia (EÚ) 2023/1230 a AI Act a prečo? Ku každému bodu uveď id ustanovenia a over ho nástrojom `cite`.

## Čo by mal asistent nájsť

Overené nástrojmi `get_provision` a `cite` nad indexom v0.2.0. Nie je to právne poradenstvo.

| Dokument | Zistenie | Ustanovenie |
|---|---|---|
| 01 ES vyhlásenie o zhode | Smernica 2006/42/ES sa zrušuje od 20. 1. 2027; výrobok uvedený na trh po tomto dátume potrebuje **EÚ vyhlásenie o zhode** podľa nariadenia, nie ES vyhlásenie podľa smernice | `eu-2023-1230:art51.par2`, `eu-2023-1230:art52.par1` |
| 01 | Vyhlásenie sa robí podľa vzoru v prílohe V časti A a aktualizuje sa | `eu-2023-1230:art21.par2` |
| 01 | Ak linka obsahuje bezpečnostný systém zo zistenia k dokumentu 03, vnútorná kontrola výroby (modul A) už nestačí: kategórie z prílohy I časti A vyžadujú modul B+C, H alebo G, teda notifikovanú osobu | `eu-2023-1230:annexI.A`, `eu-2023-1230:art25.par2` |
| 02 Návod na použitie | Digitálny návod je dovolený, ale musí sa dať vytlačiť a stiahnuť, byť **online počas životnosti a najmenej 10 rokov**, na výrobku musí byť uvedené, ako sa k nemu dostať. „Tlačená verzia sa neposkytuje“ nestačí: na žiadosť pri kúpe ju výrobca dodá **bezplatne do mesiaca** | `eu-2023-1230:art10.par7` |
| 02 | Návod musí byť v jazyku, ktorý určí členský štát; „slovenský preklad kapitol 1–4 na vyžiadanie“ nepokrýva celý návod. Výnimka iba pre návod na údržbu pre špecializovaný personál | `eu-2023-1230:art10.par7`, `eu-2023-1230:annexIII.1.7.4` |
| 03 Kamerový systém | Bezpečnostná funkcia so samovyvíjajúcim sa správaním (strojové učenie, mesačné dotrénovanie) je kategória **prílohy I časti A bod 6** (bod 5, ak by sa predával samostatne) | `eu-2023-1230:annexI.A` |
| 03 | Ovládací systém sa nesmie meniť nekontrolovane ani počas učenia; rozhodnutia týkajúce sa bezpečnosti sa musia dať zaznamenať a údaje uchovať jeden rok. „Nová verzia modelu sa nasadí bez zásahu výrobcu“ treba posúdiť proti týmto požiadavkám | `eu-2023-1230:annexIII.1.2.1` |
| 03 | Systém AI ako bezpečnostný komponent výrobku, ktorý podlieha posúdeniu treťou stranou podľa predpisu z prílohy I AI Act (strojové zariadenia), je **vysokorizikový**; povinnosti pre tieto systémy sa uplatňujú od **2. 8. 2028** | `eu-2024-1689:art6.par1`, `eu-2024-1689:annexI.A`, `eu-2024-1689:art113` |
| 03 | Výrobca linky je pre tento systém poskytovateľom AI: povinnosti poskytovateľa vysokorizikového systému | `eu-2024-1689:art16` (`obligations_by_role` → `poskytovatel_ai`) |

Čo index **nevie**: ktorý predpis určuje pre SR jazyk návodu (nie je medzi piatimi predpismi v indexe) a či konkrétny
model spĺňa požiadavky. To posúdi notifikovaná osoba a právnik.
