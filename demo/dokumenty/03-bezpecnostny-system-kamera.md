# Technický popis: kamerový bezpečnostný systém SafeZone na linke PL-200

*Fiktívny dokument pre ukážku pravo-mcp.*

Ochranné oplotenie robota v zóne paletizácie nahrádza kamerový systém SafeZone vlastného vývoja. Dve kamery sledujú
pracovný priestor; neurónová sieť (model rozpoznávania osôb) vyhodnocuje obraz a pri vstupe človeka do zóny robot
zastaví (zastavenie kategórie 1). Systém tak plní bezpečnostnú funkciu namiesto svetelnej závory.

Model sa každý mesiac automaticky dotrénuje na záberoch z prevádzky zákazníka, aby sa znížil počet falošných
zastavení (napr. pri prechode vysokozdvižného vozíka). Nová verzia modelu sa nasadí bez zásahu výrobcu.

Systém sa predáva iba ako súčasť linky PL-200, nie samostatne.
