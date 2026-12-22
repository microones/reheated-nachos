# Reheated Nachos
<img width="1257" height="760" alt="Captura de pantalla 2026-11-25 a les 13 19 42" src="https://github.com/user-attachments/assets/57d85b0f-dcc6-4075-879d-6b5b5cb3f89e" />


## Què és Reheated Nachos?
Reheated Nachos és un cronòmetre que permet fer seguiment del temps que dediques a una tasca. Amb cada temporitzador, escalfaràs un plat de menjar al teu gust.

## D'on surt la idea de Reheated Nachos?
És un "remake" de l'aplicació mòbil Forest, amb què es podia plantar un arbre mentre estudiaves. Una empresa més grossa va comprar l'aplicació i ara és de pagament amb subscripció mensual.

## Què vol dir el nom Reheated Nachos
Reheating nachos is internet-speak for producing creative work—such as a song, album, acting performance, lewk, etc.—that is similar to, but (usually) not as good as, one that came before. In other words, to reheat nachos is to build on someone else’s work (or one’s own) without adding anything new or fresh. (https://www.merriam-webster.com/slang/reheat-nachos)

A més, literalment es poden reescalfar natxos! 

## L'app (v1.0)
Una pàgina senzilla: entres amb correu i contrasenya, tries el menjar, poses una etiqueta i el poses a escalfar (▶) fins que l'atures (■). Entremig el pots posar en pausa (❚❚) i reprendre'l (▶): el temps en pausa no compta. Si l'atures abans de 10 segons de temps efectiu (sense comptar les pauses), el plat no es desa. L'estat de la pausa es desa al servidor, així que es manté entre dispositius. Just a sota hi ha el quadre "darrer plat escalfat", amb el dibuix del plat, l'etiqueta, el temps i els botons per valorar-lo, comentar-lo, editar-lo o esborrar-lo. Més avall hi ha els apartats **estadístiques** (obert per defecte) i **amics**, que es despleguen a la mateixa pàgina i recorden si els has deixat oberts o tancats. A baix de tot hi ha la caixeta cap a la configuració.

A la pàgina principal, cada dispositiu recorda quins desplegables tens oberts i quins tancats (estadístiques, amics, filtres, dades de la gràfica, tots els amics i pendents de resposta); sense res desat, estadístiques surt obert i la resta tancats.

Fet amb [Bun](https://bun.sh), SQLite (`bun:sqlite`) i [Better Auth](https://www.better-auth.com). Sense framework ni compilació: `server.ts` serveix l'API i `public/index.html`.

### Pomodoro
Un plat més del selector, el tomàquet, que s'escalfa per blocs (mode pomodoro; internament el plat es diu `pomodoro`): en triar-lo, a sota s'escriu quants blocs, de quants minuts, i quants minuts de descans entre bloc i bloc (0 = sense descans). Els números es recorden en aquest dispositiu (com el menjar triat). Amb ▶ comença un compte enrere del primer bloc ("bloc 1 de 4"); en acabar, ve el compte enrere del descans (en gris, amb els tomàquets en blanc i negre) i després el bloc següent. Cada bloc es desa com un plat a part (a les estadístiques, 4 blocs de 50 minuts són 4 plats de 50 minuts), però tots formen una sessió. Dins d'un bloc es pot posar en pausa (allarga el bloc, la pausa no compta); al descans, no. El ■ acaba la sèrie abans d'hora en qualsevol moment: el bloc a mitges es desa com sempre (si passa dels 10 segons) i els blocs ja fets es queden.

A "tots els plats" (i al "darrer plat escalfat"), la sessió surt com un sol plat, el plat pare: comença quan comença el primer bloc i el seu temps és el dels blocs (els descansos no compten). Al costat de l'etiqueta, "▸ 4 blocs" la desplega com un fil i a sota surten, en ordre, els blocs i els descansos, cadascun amb l'hora i el temps, per veure com va anar. La valoració i el comentari són de la sessió; editar-la només en canvia l'etiqueta (també la de tots els blocs), i esborrar-la esborra tots els blocs. Mentre la sessió continua no es pot editar ni esborrar. Els filtres i l'ordre de la llista miren la sessió sencera (per exemple, "més de 60 min" compta el temps de tots els blocs), i les gràfiques filtrades hi compten tots els seus blocs. A l'exportació CSV, cada bloc surt a part amb la valoració i el comentari de la seva sessió. Els blocs desats abans que hi hagués sessions es van agrupar sols: els seguits, amb la mateixa etiqueta i menys d'una hora entre ells, són una sessió, i el temps entre bloc i bloc, el descans (pauses incloses).

Tot ho porta el servidor (`pomodoro.ts`): no cal tenir l'app oberta perquè la sèrie continuï. Cada cop que algú demana l'estat (tu, els teus amics, el panell d'admin), es desen els blocs que ja han acabat i es comencen els que toquen. El servidor només accepta de 1 a 12 blocs, d'1 a 240 minuts, i de 0 a 60 minuts de descans (enters). Amb les notificacions activades, la del plat en marxa diu quin bloc és i quant en queda, o quan torna a començar després del descans; quan es passa d'un bloc al descans o al revés amb la pàgina en segon pla, avisa amb so.

Un altre plat, les crispetes, va amb un temporitzador: com el tomàquet però d'un sol bloc i sense descansos. En triar-les, a sota s'escriu de quants minuts (d'1 a 240; es recorda en aquest dispositiu, i si no, 25). Amb ▶ comença el compte enrere, i al microones la bossa s'unfla: al principi és plana, als 5 minuts ja s'ha unflat una mica i quan se n'ha fet el 66 % és ben grossa (si el temporitzador és tan curt que el 66 % arriba abans que els 5 minuts, és a dir, de menys de 7 minuts i mig, la del mig surt al 33 %). En arribar a zero, el plat es desa sol amb el temps just del temporitzador (les pauses no compten), i a la llista i al selector surt el cubell de crispetes. També es pot aturar abans, com qualsevol plat. Ho porta el servidor (la columna `timer.targetMs`, i `advance()` de `pomodoro.ts` les acaba quan toca), així que no cal tenir l'app oberta. Amb les notificacions activades, la del plat en marxa diu quant en queda i, si la pàgina és oberta (encara que sigui en segon pla), en acabar avisa amb so que les crispetes ja són fetes.

Cada plat surt de tres maneres: per triar-lo al selector, en color si ja l'has escalfat alguna vegada (l'has desbloquejat) i, si no, en blanc i negre, per descobrir (mentre s'escalfa, el selector el mostra sempre en blanc i negre: el color ja és al microones); escalfant-se, dins del microones i del color del tema (o vermell, amb "mantenir icona original"); i ja escalfat, amb els seus colors de debò (el tomàquet vermell i verd; els natxos daurats, en un bol marró), sigui quin sigui el tema. Ja escalfat surt a la caixa del "darrer plat escalfat" i, en petit, a l'esquerra de cada fila de "tots els plats" (sense el nom del plat).

Quins plats ha desbloquejat cadascú es desa a la taula `unlocked_food`, que omple la mateixa base de dades (amb un trigger) cada cop que es desa un plat acabat, sigui com sigui (aturant-lo, un bloc del pomodoro, una importació); així no cal mirar tots els plats cada cop. Esborrar els plats no torna a bloquejar el plat. Quan es va crear, s'hi van posar els plats que cadascú ja havia escalfat.

El tomàquet és un dibuix a mà (`logos/tomaquet-original.jpg`). `logos/tomaquet.py` en treu el paper (PNG transparent) i fa les tres versions: `public/tomaquet-color.png`, `public/tomaquet.png` (blanc i negre) i `public/microones-reheating-pomodoro-a-ma-bw-1.webp` (tot vermell, sobre el plat del microones i amb el mateix fum dels natxos). Les crispetes també són dibuixos a mà: les tres bosses (`logos/crispetes-bosses-original.jpg`) i el cubell (`logos/crispetes-original.jpg`). `logos/crispetes.py` fa `public/crispetes-color.png`, `public/crispetes.png` (blanc i negre) i les tres etapes del microones, `public/microones-reheating-crispetes-1.webp`, `-2` i `-3` (totes a la mateixa escala, perquè es vegi com creix la bossa). Els natxos en color (`public/natxos-color.png`) surten del seu microones escalfant amb `logos/natxos-color.py`, que els pinta daurats i el bol de sota, marró.

### Gràfiques d'estadístiques
A l'apartat estadístiques de la pàgina principal, primer hi ha "tots els plats" (els 5 darrers i els filtres, que també fan servir les gràfiques) i després les gràfiques, de la que diu més a la que menys: el temps del període (amb la taula de TOTAL i etiquetes), el calendari de l'any i els quesitos. Estan dibuixades en SVG sense cap llibreria i amb la paleta de l'app (vermell, negre i grisos):

- **Període per defecte**: en obrir-les (les teves o les d'un amic), surt el període més curt, entre setmana, mes, any i tot, que té algun plat escalfat; el dia mai, és massa detallat. Quan tries una pestanya o canvies de període, ja es queda el que has triat.

- **El període triat**: una barra vermella per franja (hores del dia, dies de la setmana o del mes, mesos de l'any). Una ratlleta negra marca a quina altura va arribar el període anterior. A "tot", des del mes del primer plat fins ara: una barra per mes (o per any, si són més de 3 anys), sense període anterior; a sota, el total, quants plats i la mitjana dels dies que n'has escalfat, i el mapa de calor és el d'aquest any. Passant-hi per sobre amb el ratolí (o amb el tabulador) es veu el detall en un quadre a sobre de la gràfica, que no la tapa; amb un clic o un toc el quadre es queda fixat fins que es toca un altre punt o fora de la gràfica (al mòbil és l'única manera: tocar les gràfiques no selecciona text ni obre menús del navegador). Al mapa de calor, el dia assenyalat es marca amb una vora negra. "dades de la gràfica" ho mostra tot en una taula.
- **Resum**: total del període i diferència amb l'anterior (↑/↓, temps i %). Si el període encara no s'ha acabat, es compara amb l'anterior fins al mateix moment.
- **Quesitos**: dos, l'un sota l'altre, del període triat. Cadascun és petit (5,5 em) i té la llegenda al costat, amb tot l'ample que queda; al mòbil, la llegenda va a sota. "Plats": quin plat s'ha escalfat (de l'etiqueta triada, si n'hi ha), amb el dibuix del plat a la llegenda i a la bafarada. "Etiquetes": com es reparteix el temps entre les etiquetes ("sense etiqueta" en un to molt clar; no surt al perfil d'un amic que no comparteix les etiquetes, ni quan s'ha triat una etiqueta a la taula, perquè llavors no diu res). Les porcions van de la més grossa a la més petita, sempre en tons del color del tema, triats segons com de clar és: d'un color fosc (com el negre), cap al blanc; d'un de clar, cap al negre; d'un de mitjà, alternant. Amb més de sis, a partir de la sisena s'ajunten a "altres (N)", en un altre to clar. La llegenda diu el nom (i el dibuix del plat), el temps i el %. Passant el ratolí per una porció o tocant-la, la seva línia de la llegenda queda marcada (i les altres porcions, més clares); passant-lo per una línia, es marca la seva porció. Necessiten saber el plat de cada registre: `/api/timers/all` i les estadístiques dels amics ara també porten `food`.
- **Plats escalfats**: mapa de calor de l'any del període triat, un quadret per dia (gris si no hi ha res; quatre tons del tema: < 1 h, 1–2 h, 2–4 h, 4 h o més, cada cop més intensos; amb un tema fosc van del clar al color, i amb un de clar, del color al fosc, perquè els quatre es distingeixin).

**Per etiqueta**: la taula de TOTAL i etiquetes fa de selector. Tocant una etiqueta, a cada barra la seva part queda en vermell i la resta en gris, i la ratlleta, el resum i el mapa de calor passen a ser només d'aquella etiqueta. TOTAL ho torna a mostrar tot.

Com la taula, cada sessió compta al dia on comença, excepte a la vista per dia, on es reparteix entre les hores que ocupa.

### Valoració
A "tots els plats" de primer en surten 5 ("mostra'n 10 més" o "mostra'ls tots" en mostren més). A "tots els plats", el desplegable "filtres" (tancat per defecte) filtra per cada columna:

- **Data**: "des de" i "fins a" (tots dos dies inclosos), o les dreceres tot (sense límits), avui, aquesta setmana, aquest mes i aquest any; la que correspon a les dates triades surt en negreta.
- **Etiqueta**: una llista tancada amb les teves etiquetes (de més a menys usada) i "sense etiqueta".
- **Plat**: una llista tancada amb els plats (natxos, tomàquet, crispetes).
- **Temps**: "més de" i "menys de", en minuts enters.
- **Valoració**: una llista tancada (qualsevol, sense valorar, d'1 a 5 estrelles).
- **Comentari**: amb comentari, sense comentari, i text que contingui el comentari (sense distingir majúscules).

Data, etiqueta, plat, temps i valoració poden tenir diversos valors: quan el camp és ple, al costat surt un + que n'afegeix un altre del mateix filtre (a sota, amb una "o" entremig; la creu el treu). N'hi ha prou que un plat compleixi un dels camps d'un filtre (o), però ha de complir tots els filtres (i): "física o peli, i crispetes" és física o peli, i que siguin crispetes. Les dreceres de data substitueixen tots els períodes per un de sol, i "treu els filtres" també treu els camps de més. El comentari en té un de sol.

Amb filtres, a sobre de la taula surt quants plats hi passen i quant temps sumen, i les gràfiques i el mapa de calor es fan només amb aquests plats (a dalt de les gràfiques ho avisa, amb un enllaç per treure'ls). El servidor valida cada filtre abans de tocar la DB (`GET /api/timers` i `GET /api/timers/all` amb `periode=<des>~<fins>` en ms, `etiqueta`, `plat`, `temps=<més de>~<menys de>` en minuts, `estrelles=cap|1..5`, `comentari=si|no` i `text`; els cinc primers es poden repetir, com a molt 10 cops cadascun, i els valors repetits d'un mateix filtre van amb OR): enters dins d'un rang, valors d'una llista tancada i com a molt 100 caràcters; si no, respon amb un error. La consulta es munta només amb fragments fixos i tots els valors van com a paràmetres; el `%` i el `_` del text es busquen tal qual.

A "tots els plats", clicant el nom d'una columna (data, etiqueta o temps total) la taula s'ordena per aquesta columna, i tornant-hi a clicar, a l'inrevés; la fletxa (▴ ascendent, ▾ descendent) marca l'ordre actual, que es recorda. L'ordre el fa el servidor (`GET /api/timers?sort=data|etiqueta|temps&dir=asc|desc`), així "mostra'n 10 més" segueix el mateix ordre. Les etiquetes buides van sempre al final. Per defecte, els més nous primer.

A "tots els plats", l'estrella buida de cada sessió desplega cinc estrelles per valorar-la d'1 a 5; la creu la treu. Un cop valorada, a l'ordinador s'hi veuen les cinc estrelles (les triades, plenes) i al mòbil, per estalviar espai, el número i una estrella plena ("4★").

### Comentaris
Mentre el plat s'escalfa, la icona de bafarada que hi ha al costat de l'etiqueta obre el mateix quadre a la pantalla d'inici (si s'atura amb un comentari a mig escriure, es desa sol). Un cop acabada, a "tots els plats", la icona de bafarada (al costat del llapis) obre sota la sessió un quadre per escriure'n un comentari en markdown; a sota s'hi veu el text ja formatat mentre escrius (títols, **negreta**, *cursiva*, ~~ratllat~~, llistes, tasques `- [ ]`, cites, `codi`, blocs de codi i enllaços). Desa amb "desa" o Cmd/Ctrl+Enter. Si el plat ja té comentari, la bafarada l'obre per llegir-lo, ja formatat i dins d'una caixa, amb un llapis per editar-lo ("cancel·la" torna a la lectura). Els comentaris són privats: només els veu qui els ha escrit (tampoc l'admin). Al compte demo, com la resta de dades, són compartits per tothom qui prova la demo.

### Amics
A l'apartat amics de la pàgina principal (no hi és al compte demo, que és compartit):

- **Sol·licituds**: s'envien des de "potser coneixes", cercant el nom o escrivint el correu a "afegeix un amic" (a baix de tot) i prement la personeta amb un +. Amb el correu, la resposta és sempre "sol·licitud enviada", tant si té compte com si no: així no es pot esbrinar de qui és un correu. Si aquella persona es dona d'alta més endavant, la veurà. Si dues persones se l'envien l'una a l'altra, ja són amigues. Les rebudes surten a dalt de tot (si no n'hi ha, no surt res) i es poden acceptar o rebutjar. Les enviades i encara pendents es despleguen a "pendents de resposta" (tancat per defecte) i es poden cancel·lar. A la caixeta "amics" de la pàgina principal surt quantes en tens per respondre. Com a molt 30 sol·licituds al dia per usuari.
- **Llistat**: a dalt, "ara mateix" (amb un quadret vermell que emet ones), qui està escalfant un plat (en directe: el rellotge corre i es torna a demanar cada 20 segons mentre la pàgina es veu, encara que el desplegable estigui tancat, i també en obrir-lo i en tornar a la pàgina des d'una altra app); el mateix quadret batega a la caixeta "amics" de la pàgina principal, perquè vingui de gust obrir-la. A sota, "amics actius recentment": els que han escalfat alguna cosa els darrers 8 dies (només si comparteixen les estadístiques), amb el temps d'aquesta setmana. I tancat per defecte, "tots els amics", amb un cercador. Cada amic surt amb la seva foto o, si no en té, la inicial dins d'un natxo del color del tema, en un quadret. El gir del natxo surt de l'id del compte: cadascú té el seu, sempre és el mateix i tothom el veu igual. És el mateix a "potser coneixes", a la cerca, a la llista d'amics d'un amic i al panell d'admin. Al mòbil, l'estat baixa a sota del nom i fa salts de línia. A dalt de tot, en col·lectiu, quant heu escalfat entre tots aquesta setmana.
- **Potser coneixes**: fins a 5 amics dels teus amics, primer els que tenen més amics en comú amb tu. No hi surten els que ja tenen una sol·licitud pendent amb tu (si l'acabes d'enviar des d'allà, s'hi queda fins que tornes a carregar la pàgina, per si la vols cancel·lar).
- **Cercar pel nom**: el camp "afegeix un amic" accepta un nom (botó de la lupa) o un correu (botó de la personeta amb un +). Cada paraula escrita ha de ser el començament d'una paraula del nom, sense mirar accents ni majúscules. Calen 3 lletres, surten com a molt 8 persones (foto, nom i amics en comú, mai el correu) i es poden fer 40 cerques per hora, perquè ningú no pugui treure la llista d'usuaris. No hi surten el compte demo, els comptes sense confirmar ni els eliminats. Si havies enviat una sol·licitud a un correu, la cerca no ho diu: revelaria de qui és.
- **Que no et trobin**: a la configuració, "qui no és amic teu | et pot trobar pel nom" (activat per defecte, també als comptes d'abans). Si es treu, no surts ni a la cerca ni a "potser coneixes"; els amics dels teus amics et continuen veient a la llista d'amics d'ells.
- **Perfil d'un amic** (`/app/amics?amic=<id>`): les mateixes gràfiques que les teves estadístiques, amb els seus plats, i el que heu fet junts en positiu (dies que tots dos heu escalfat plats aquesta setmana, ratxa conjunta). No hi ha rànquings ni classificacions. També s'hi pot deixar de ser amics. "Deixa de ser amics" demana confirmació, i la pregunta es queda fins que la contestes.
- **Nicknames**: al perfil d'un amic, el llapis del costat del nom li posa un nom teu (com a Discord), de com a molt 50 caràcters; deixant-lo buit, es treu. És privat: es desa a la taula `friend_nickname` (qui el posa, a qui i el nom) i només el veus tu, ni l'amic ni ningú més. A tot arreu on surt aquell amic (ara mateix, actius, tots els amics, la llista d'amics d'un altre amic) veus el nickname; al perfil, amb el seu nom de debò a sota. El cercador d'amics busca pels dos noms.
- **Amics dels amics**: al perfil d'un amic surt quants amics té ("▸ 3 amics"); clicant-hi, la llista, amb la foto i el nom de cadascun (mai el correu) i, si encara no és amic teu, la personeta amb un + per enviar-li la sol·licitud (o "accepta la sol·licitud", si te n'havia enviat una). Un cop enviada, hi diu "sol·licitud d'amistat enviada", amb una X per cancel·lar-la. A "potser coneixes" i a la cerca és igual. Clicant el nom d'algú que no és amic teu, només en veus la foto i el nom, i el botó: ni el correu, ni els seus amics, ni estadístiques. Només es pot fer amb amics d'amics teus o amb qui es pot trobar pel nom (el servidor ho comprova), i a "pendents de resposta" la sol·licitud surt pel nom, perquè el seu correu no el saps.
- **Foto de perfil**: es tria a la configuració. El navegador en retalla el centre en quadrat i la redueix a 256×256 abans de pujar-la (JPEG, PNG o WebP, comprovat pels primers bytes; com a molt 300 KB). Es desa a la DB (taula `avatar`) i la poden veure els teus amics, els amics dels teus amics i, si et poden trobar pel nom, qualsevol persona amb compte (menys el demo). Surt en un quadret amb la vora dels botons: al llistat d'amics, al perfil (gran) i al peu de la pàgina (la teva).
- **En directe**: qui escalfa un plat ara mateix porta el fum del logo a sobre de la foto (o al costat del nom, si no en té), que puja i baixa suaument (quiet si el sistema demana menys animacions).
- **Privacitat**: un amic només veu el que tu comparteixes a la configuració. Els comentaris i les valoracions no es comparteixen mai.

### Configuració
A `/app/configuracio` (tampoc al compte demo). Tot es desa d'un cop amb "desa els canvis", que surt a dalt (i s'hi queda enganxat) només si hi ha canvis sense desar; si surts de la pàgina amb canvis pendents, el navegador avisa.

- **Perfil**: la foto, el nom i el correu junts. La foto es tria clicant-la o amb "tria una foto"/"canvia la foto", i es pot treure; el nom és el que veuen els teus amics. El correu nou no canvia en desar: s'hi envia un enllaç (`POST /api/auth/change-email`), i només en clicar-lo passa a ser el del compte (així sempre és una adreça que pots llegir). Llavors l'adreça vella rep un avís del canvi, i les sol·licituds d'amistat que tenia pendents passen a la nova. Un correu que ja és d'un altre compte respon igual i no envia res, i els correus d'un sol ús no s'hi poden posar. Té els mateixos límits que la resta de correus.
- **Gràfiques**: quatre botons, un per gràfica (temps, plats, etiquetes i calendari); negre = es veu. Per defecte, totes. Es desa al compte (`settings.hiddenCharts`, les que no es volen veure) i també és el que veu tothom al teu perfil: al perfil d'un amic surten les gràfiques que ell ha triat, no les teves (`GET /api/friends/<id>` retorna `hiddenCharts`); la taula de TOTAL i etiquetes surt sempre.
- **Què veuen els teus amics**: les teves estadístiques, les etiquetes dels plats, el plat que escalfes ara mateix i el teu correu electrònic (tot activat per defecte). Si treus el correu, els teus amics no el veuen enlloc (ni a la llista, ni al perfil, ni a les sol·licituds que els envies). Les etiquetes abans venien desactivades: quan es va afegir l'opció del correu, es van activar per a tothom.
- **So**: "en acabar o aturar el plat", amb un altaveu (amb ones si és encès, creuat si no). Encès per defecte; és d'aquest dispositiu (es desa al navegador amb "desa els canvis"). En encendre'l se sent el ding (vegeu "So" més avall).
- **Notificacions**: "el plat en marxa" (vegeu més avall).
- **A baix**, sense capçalera: "exporta les dades" (tots els plats en un fitxer CSV) i "canviar contrasenya", que porta a `/app/canvia-contrasenya` (cal la contrasenya actual; tanca la sessió als altres dispositius).
- **Eliminar compte permanentment**: el botó vermell de baix de tot. Cal tornar a escriure la contrasenya. És un esborrat suau (`POST /api/account/delete`): els plats i la configuració es queden a la DB amb el mateix id d'usuari, però el correu passa a ser `eliminat-<id>@eliminat.invalid` i el nom "compte eliminat", així el correu real ja no queda mai vinculat a aquestes dades (la taula `deleted_user` en guarda la data). S'esborren les sessions, la contrasenya, les amistats, les sol·licituds (enviades i rebudes a aquell correu), la foto i el plat que s'escalfava. Ja no es pot entrar amb aquell correu, i l'admin el pot tornar a donar d'alta com un compte nou. El compte demo i els d'administrador no es poden eliminar així.

### Receptes preferides
Clicant el microones (quan no s'escalfa res) surt, a sota, la llista de receptes: un plat amb tot el que cal per tornar-lo a escalfar (l'etiqueta; els blocs, els minuts i el descans del tomàquet; els minuts de les crispetes). Cada fila mostra el dibuix del plat, l'etiqueta (o el nom del plat, si no en té) i els números (al mòbil, a sota del nom). Triar-ne una posa el plat, l'etiqueta i els números, a punt per començar (no comença sola); la paperera la treu. L'última fila, "+ desa ...", desa el que hi ha triat ara. La mateixa recepta no es desa dos cops, i com a molt n'hi ha 20.

Es desen al compte, a la taula `recipe` (`GET /api/recipes`, `POST /api/recipes` amb `{ food, label, pomodoro? | minutes? }`, comprovats igual que en començar el plat, i `POST /api/recipes/<id>/delete`). Només les veu qui les ha desat; s'esborren en eliminar el compte. El compte demo no en té.

### So
- **Ding** (`public/so-ding.mp3`): quan atures el plat (els natxos sempre s'aturen a mà; també el tomàquet o les crispetes abans d'hora) i quan s'acaba el descans del tomàquet.
- **Pips llargs** (`public/so-acabat.mp3`): quan s'acaba el temps sense que hi facis res, el temporitzador de les crispetes o un bloc del tomàquet.

Sona a la pàgina oberta (també en segon pla: hi ha un temporitzador just per a l'hora d'acabar), un cop per final; no sona si fa més de 5 minuts que s'ha acabat (el dispositiu dormia). Els navegadors només deixen sonar una pàgina que ja s'ha tocat. S'apaga a la configuració. Els sons són de Pixabay ("microwave done sfx", de mrstokes302, i "microwave ding", de freesound_community), retallats el silenci inicial i passats a mono a 96 kbps amb `ffmpeg`.

### Notificacions
A la configuració, "el plat en marxa" (per dispositiu: es desa al navegador i demana permís). Mentre hi ha un plat escalfant-se surt una notificació amb el plat, l'etiqueta i des de quina hora s'escalfa; canvia en fer pausa o continuar, el temps s'actualitza cada minut mentre la pàgina és oberta (fins i tot en segon pla) i desapareix en aturar. La fa el service worker (`public/sw.js`), sense servidor de push: només surt al dispositiu on s'ha engegat.

- **Botons**: "pausa"/"continua" i "atura" (Chrome i navegadors basats en Chromium; Firefox i Safari no en tenen: tocar la notificació obre l'app). Funcionen amb la pestanya tancada si el navegador és obert.
- **Icones**: `icona-192.png` a dins i `insignia-96.png` (blanca i transparent) a la barra d'estat d'Android. Amb l'app instal·lada a Chrome d'Android, la notificació surt com d'una app pròpia; sense instal·lar, o a Firefox, surt com del navegador.
- El rellotge no corre dins de la notificació (les webs no poden fer-ho) i a Android es pot treure lliscant; si es treu, no torna a sortir fins que el plat canvia d'estat.

### Pendent: temporitzadors conjunts
Un microones compartit per escalfar plats amb amics alhora. Està tot descrit a [docs/temporitzadors-conjunts.md](docs/temporitzadors-conjunts.md).

### Mòbil
Per sota de 600 px d'amplada la pantalla d'inici posa l'etiqueta i el comentari en una fila i play/stop i pausa, grans, en una altra; a "tots els plats" cada plat ocupa dues línies (data i temps; etiqueta i icones) perquè res no surti de la pantalla, i les capçaleres per ordenar queden en una fila a sobre.

### Rutes
Totes, menys `/app/demo`, requereixen sessió iniciada; sense sessió, mostren (o porten a) el formulari d'entrada.

| ruta | què hi ha |
| --- | --- |
| `/app/` | el microones, el selector de plats, el comptador i els botons; el darrer plat escalfat; els apartats desplegables estadístiques (per dia, setmana, mes i any, total i per etiqueta, i tots els plats, que es poden ordenar per columna, valorar de 1 a 5 estrelles, comentar, editar o esborrar) i amics (sol·licituds, qui escalfa ara mateix, llistat amb cercador i pendents) |
| `/app/estadistiques`, `/app/amics` | adreces d'abans: porten a `/app/` amb l'apartat obert |
| `/app/amics?amic=<id>` | el perfil d'un amic |
| `/app/configuracio` | foto i nom, què veuen els teus amics, notificacions, exportar les dades i l'enllaç per canviar la contrasenya |
| `/app/canvia-contrasenya` | canvi de contrasenya |
| `/app/admin` | el panell d'admin (només per als admins; als altres, el servidor els porta a `/app/`). S'hi arriba clicant el teu correu a baix de tot, i es pot desar a les adreces d'interès |
| `/app/demo` | pública: inicia sessió amb el compte demo i porta a `/app/` (si ja tens una sessió oberta, només et porta a `/app/`) |
| `/app/api/timers/export` | descarrega els plats acabats en CSV estàndard (RFC 4180, UTF-8, separat per comes) amb les columnes `inici`, `fi` (ISO 8601, UTC), `etiqueta`, `plat`, `durada` (h:mm:ss), `durada_segons`, `valoracio` (1-5, buida si no se n'ha fet) i `comentari` (el markdown tal qual) |

Els apartats fan servir la mateixa pàgina (`public/index.html`), que mostra la vista que toca segons la ruta. Per afegir-ne un: el nom a `SECTIONS` de `server.ts`, i una entrada a `APARTATS` i un `<section id="vista-<nom>">` a `index.html`.

### Posar-la en marxa
```bash
bun install
echo "BETTER_AUTH_SECRET=$(openssl rand -base64 32)" > .env
bun run server.ts        # http://localhost:3002/app/
```

- Configuració a `.env`: `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` (l'adreça pública); opcionals `PORT`, `BASE_PATH`, `DB_PATH`.
- Les dades són a `reheated-nachos.db`; les taules es creen soles en arrencar.
- En producció corre amb pm2 i nginx hi envia `/app` (vegeu `nginx-app.conf`). Cal que nginx passi la IP real a `X-Forwarded-For`, que es fa servir per limitar els intents de login.

### Usuaris
Qualsevol es pot registrar des de la pàgina d'entrada ("no tens compte? registra't": nom, correu i contrasenya dues vegades). El compte no es pot fer servir fins que es confirma el correu amb l'enllaç que s'hi envia; l'enllaç obre la sessió directament. Si s'intenta entrar sense haver-lo confirmat, s'hi torna a enviar. "Has oblidat la contrasenya?" envia un enllaç per triar-ne una de nova (és a `/app/?token=...`); fer-lo servir tanca totes les sessions del compte.

Tot el correu és a `correu.ts`:

- **Remitent**: una adreça de Gmail amb una contrasenya d'aplicació, que es posa al panell d'admin (apartat "correu"). La contrasenya es desa a la DB xifrada amb `BETTER_AUTH_SECRET` (AES-256-GCM) i el panell no la torna a mostrar mai: només diu quina adreça envia. Abans de desar-la es comprova amb Gmail. Si no n'hi ha cap al panell, es fan servir `SMTP_USER` i `SMTP_PASS` de `.env`, si hi són. Sense cap remitent, en desenvolupament els correus surten al registre del servidor (amb els enllaços), i en producció no s'envia res.
- **Model**: tots els correus tenen el logo a dalt (`logos/correu-logo.png`, adjunt dins el correu, sense carregar res de fora), el text, un botó vermell amb l'enllaç i l'enllaç escrit per si el botó no funciona; i la mateixa versió en text pla. Al panell, "mira el model" el mostra i "envia-me'l" te l'envia.
- **Enllaços**: d'un sol ús i amb caducitat (24 hores per confirmar el correu, una hora per a la contrasenya). Els de la contrasenya es desen a la DB xifrats (hash); els de confirmar el correu són signats i no es desen.
- **No es revela qui té compte**: registrar-se amb un correu que ja en té respon igual que un de nou (i a l'amo li arriba un correu que li ho diu), i demanar la contrasenya d'un correu desconegut respon igual que un de conegut.
- **Límits**: com a molt 3 correus al dia a una mateixa adreça; 10 peticions que envien correu al dia per IP; 400 correus al dia en total (Gmail en deixa uns 500). En passar del 80 %, s'envia una alerta al remitent (un cop al dia). El que passa dels límits no s'envia, però la resposta és la mateixa.
- **Bots**: els formularis tenen un camp amagat que només omplen els bots; la IP que l'omple queda bloquejada 24 hores (i se li respon com si hagués anat bé). També es bloqueja la IP que fa més de 30 peticions que envien correu en una hora. Una IP bloquejada no pot fer res d'entrar, registrar-se ni de contrasenyes. No es poden fer servir correus d'un sol ús (mailinator i companyia).

Els comptes que ja existien abans del registre es van marcar com a confirmats, i els que crea un admin també ho estan. Els admins també poden crear comptes des del panell d'admin (`/app/admin`: si ets admin, clicant el teu correu a baix de tot) o al servidor:

```bash
bun run crea-usuari.ts [--admin] correu@exemple.cat "Nom"
```

Cada compte nou rep una contrasenya aleatòria que s'ha de canviar en entrar per primer cop.

A dalt de tot, el panell d'admin mostra l'estat de l'app en quatre xifres: quanta gent hi ha entrat en 7 i 30 dies (obrir l'app compta, encara que no s'escalfi res; es desa un cop per usuari i dia), comptes nous en 7 dies (i quants no han confirmat el correu), correus enviats en 24 hores comparats amb el límit (en vermell si s'hi acosta o si no hi ha remitent) i IP bloquejades. El desplegable "detall" té els dies amb activitat dels últims 14 (entrats, comptes nous, confirmats, correus enviats, retinguts pels límits i intents rebutjats), els correus de 30 dies per tipus, les IP bloquejades (la creu en desbloqueja una) i els darrers intents rebutjats. Sota, l'apartat "correu" (el remitent i el model) i "bloqueja una IP" (24 hores, una setmana o un any). Als usuaris que no han confirmat el correu hi surt "sense confirmar".

El panell d'admin mostra també un resum (usuaris, actius en 7 dies, temps de tots en 7 dies, qui escalfa ara) i, per a cada usuari, el temps dels últims 7 dies i el total, el darrer plat, quants plats i amics té, quan es va donar d'alta i quan va entrar per últim cop. Hi ha un cercador per correu o nom, i els que escalfen ara surten primer. Mai hi surten comentaris, valoracions ni etiquetes. La contrasenya provisional es pot copiar amb un botó. Al mòbil, cada usuari és una targeta.

A cada usuari hi surt la seva foto de perfil (o la inicial), i "edita" permet canviar-ne el nom i el correu a la mateixa fila (`POST /api/admin/users/<id>/edit`). El correu no pot ser d'un altre usuari (sense mirar majúscules), i les sol·licituds d'amistat que tenia pendents al correu antic passen al nou. El compte demo i els comptes eliminats no es poden editar.

### Demo pública
Qualsevol pot provar l'app des de l'enllaç "Prova la demo" del login (`/app/demo`), que entra amb el compte `demo@microones.cat` sense escriure cap contrasenya: el servidor crea la sessió directament (endpoint intern de Better Auth, no accessible per HTTP). No cal cap variable d'entorn.

- El compte s'ha de crear un cop al servidor: `bun run crea-usuari.ts demo@microones.cat "Demo"`. La contrasenya provisional no cal guardar-la ni canviar-la: la demo no la fa servir.
- El compte està protegit: no se'n pot canviar la contrasenya, el correu ni el nom, ni esborrar-lo o canviar-li la contrasenya des del panell d'admin.
- Dins l'app es mostra l'avís "mode demo". Les dades són compartides per tothom qui prova la demo.
- Cada IP pot entrar a la demo com a molt 10 cops per minut.
- **Tema**: a la configuració es tria qualsevol color amb el selector del sistema ("torna al vermell" recupera el de sempre). Canvia els botons, les gràfiques, el mapa de calor, el logo, el fum de qui escalfa, la icona de la pestanya i el menjar que s'escalfa al microones (el dibuix es torna a pintar al navegador: el vermell de cada píxel es canvia pel color triat). Amb "mantenir icona original" el logo, les icones i el menjar es queden vermells. Es desa al compte (el servidor només accepta `#rrggbb`) i es recorda al dispositiu perquè surti de seguida; el compte demo i qui no ha entrat sempre el veuen vermell.
- **Mode fosc** (fet, però **apagat de moment**: tothom veu el clar i a la configuració no hi surt el selector; per posar-lo en marxa, `MODE_FOSC = true` al primer `<script>` d'`index.html`): l'app segueix el mode del sistema i canvia sola quan el dispositiu passa de clar a fosc (també en tornar a l'app). A la configuració, sota el tema, es pot forçar en aquell dispositiu ("com el sistema", "clar", "fosc"; es desa al dispositiu, no al compte). Els colors de la pàgina són variables CSS (`--fons`, `--text`, `--gris`...) que canvien amb la classe `fosc` de `<html>`, posada abans de pintar res perquè no faci pampallugues. Les gràfiques agafen els seus grisos del mode, i un tema fosc (el negre) es fa servir en una versió clara perquè es vegi sobre el fons. Dibuixos: el microones es torna a pintar al navegador amb les línies clares sobre el fons fosc i el menjar del color del tema, viu; les icones en blanc i negre del selector s'inverteixen; els natxos i les crispetes de color tenen una versió (`-color-fosc.png`) amb l'interior blanc, perquè el paper transparent no es vegi negre; el tomàquet ja es veu bé tal qual.
