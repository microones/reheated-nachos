# Temporitzadors conjunts (fase 3, pendent)

Idea acordada però **encara no implementada**. Ve després de les fases 1 (amistats) i 2 (perfil dels amics amb estadístiques), que ja són a l'app.

## La idea

Un **microones compartit**: com el de la pàgina principal, però hi surt també la gent connectada que hi escalfa amb tu. És una manera de "quedar per escalfar plats" junts, a distància.

## Com funciona

- **És un cronòmetre**, no un compte enrere: un microones normal, com el de la pàgina principal.
- **Arrenca de seguida** (opció b): qui el crea comença a escalfar i convida amics; cadascú s'hi uneix quan accepta. Ningú no es queda esperant que tothom accepti.
- **Cadascú té el seu plat**, amb la seva etiqueta, els seus comentaris (privats) i la seva valoració, exactament com un plat normal.
- **Pausa i stop van per separat**: si algú fa pausa o atura el seu plat, els altres continuen.
- **El temps de cadascú compta al seu perfil**, com qualsevol altre plat. El rellotge comú només és una referència de l'estona que esteu escalfant junts (des que coincidiu); no se suma enlloc més.
- **En directe**: veus els rellotges dels altres sota el teu, i quan fan pausa.

## Notes per implementar-ho

- Model de dades possible: una taula `sessio_conjunta` (id, creadorId, startedAt, endedAt) i una columna `sharedId` a `timer` que lliga cada plat a la sessió. Les invitacions, només entre amics.
- L'estat en directe ja existeix per al llistat d'amics (`live` a `/api/friends`, refrescat cada 20 s i el rellotge compta al navegador). Per al microones compartit caldria refrescar més sovint (cada pocs segons) o bé una connexió oberta (Server-Sent Events o WebSocket amb `Bun.serve`).
- Ha de respectar la configuració de cadascú: si algú no comparteix les etiquetes, als altres no se'ls mostren.
- El compte demo, de moment, sense amics ni sessions conjuntes.
