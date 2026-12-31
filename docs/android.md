# L'app d'Android

L'app és la mateixa web (`public/index.html`) dins d'una finestra pròpia (un *WebView*: el Chrome del mòbil, sense la barra). La carpeta `android/` només té el que una web no pot fer: la notificació amb el rellotge que corre, els sons amb l'app tancada i enviar els canvis pendents quan torna la connexió. És a posta: així gairebé tot es canvia desplegant la web.

| què canvies | què cal fer |
| --- | --- |
| pantalles, textos, plats, temes, gràfiques, estadístiques | desplegar la web |
| textos, botons, fases i color de la notificació; com funciona el pomodoro; el mode sense internet | desplegar la web (`public/fora-linia.js`, `public/js/avisos.js`) |
| els **sons** de la notificació, la icona i el nom de l'app, els permisos, el domini | versió nova a Google Play |
| la versió d'Android que exigeix Google (un cop l'any) | versió nova a Google Play |

Una versió nova de la web ha de funcionar amb les apps ja instal·lades. Si mai no pot ser, s'apuja `VERSIO` a `Pagina.java` i `APP_MINIMA` a `public/js/avisos.js`: a qui tingui l'app vella li surt "actualitza l'app".

## Com funciona
- **El guió.** La pàgina envia a l'app una llista de fases amb l'hora de cadascuna ("escalfant fins a les 10:25", "a partir de les 10:25, temps de més") amb el títol, els botons i el so. L'app les segueix sola, amb alarmes del sistema. No sap què és un pomodoro. Amb l'app oberta sona la pàgina (els pips comencen 2 segons abans); tancada, la notificació, just al final.
- **Què s'hi veu.** El títol és l'etiqueta (o el plat, si no en té); a sota, el plat i el bloc, i a la dreta, el dibuix del plat, que envia la pàgina (transparent i amb l'interior blanc: es veu bé sobre el fons clar o fosc de qualsevol mòbil). El pomodoro i el temporitzador porten una barra: a Android 16, amb un tros per bloc i per descans; abans, sencera. El rellotge és exacte, però la barra no corre sola: l'app la torna a pintar cada minut, més o menys, i només amb el mòbil despert, per no gastar bateria. El dibuix i la barra calen la versió 1.0.2 de l'app.
- **Els textos** de la notificació separen les parts amb " | " ("tomàquet | bloc 2 de 4"), i en pausa ho diu la segona línia ("en pausa | queden 12:30 | bloc 2 de 4"): el títol és sempre l'etiqueta sola.
- **Els botons** es desen amb l'hora en què s'han premut i l'app obre la pàgina un moment, sense ensenyar-la, perquè ho faci. Si no pot, ho torna a provar quan hi ha connexió. Mentrestant, la notificació ja canvia: en pausar, el rellotge es congela, i en continuar torna a córrer (la pàgina envia amb la pausa com era abans, `abans`, i el botó porta `repren`; cal la versió 1.0.4).
- **En aturar** amb el botó de la notificació, en surt una de nova, "plat aturat", amb el ding, que es treu sola al cap de 15 segons (versió 1.0.4). Si s'atura des d'un altre dispositiu, la notificació desapareix sense so. El no molestar i el volum del mòbil manen sempre.
- **Clar i fosc.** L'app diu a la pàgina si el mòbil és en mode clar o fosc (amb els permisos, i de seguida que canvia), i la pàgina li diu de quin color és el fons, per pintar-ne igual la barra de l'hora i la dels botons de navegació. Amb la versió 1.0.1 o anterior, la pàgina també es fa fosca, però la barra de navegació pot quedar d'un altre color.
- **Sense internet** (també a la web): `sw.js` desa la pàgina i `fora-linia.js` les dades. Cada canvi es desa amb un identificador i l'hora, i s'envia a `POST /app/api/timers/sync`, que el repeteix com si hagués arribat a la seva hora (`sincro.ts`). Un identificador que ja ha arribat no es torna a fer mai.
- **Dos plats alhora** (un al mòbil sense connexió i un altre a l'ordinador): continua el del servidor i el del mòbil es desa com a acabat. No es perd temps de cap dels dos.
- **Ampliar amb els dits**, a les pàgines i als pop-ups, com al navegador: ho fa el WebView (`setBuiltInZoomControls` a `Pagina.java`), sense cap codi a la web. Cal la versió 1.0.5; les anteriors ignoren el gest.
- **L'enrere** del mòbil tanca primer el pop-up que hi hagi obert (l'app ho pregunta a la pàgina: `enrereApp`, a `public/js/avisos.js`), com Esc: un comentari a mig escriure no es tanca. Si no n'hi ha cap, torna a la pàgina d'abans o surt de l'app. Cal la versió 1.0.5 i la web desplegada; si no, l'enrere no fa cas dels pop-ups.
- **El primer cop** cal connexió. Si no n'hi ha, una pantalla ho diu i es torna a provar sola cada 5 segons.
- **Cal connexió** per a amics, configuració, plats preferits, filtres, entrar i sortir.
- **Canvis des d'un altre dispositiu**: amb l'app oberta, arriben de seguida (com a la web). Amb l'app tancada i un plat en marxa, Android la deixa mirar-ho com a molt cada 15 minuts (`Feina.revisa`), i més tard si el mòbil estalvia bateria: fins llavors la notificació pot ser vella. Perquè fos immediat caldria Firebase (els avisos de Google).

## Compilar i provar
Cal l'SDK d'Android (`build-tools` 36.0.0 i `platforms/android-36`) i Java 17 o més nou. No cal Android Studio.

```bash
android/compila.sh local
```

Fa `android/out/nachos-local.apk`, que obre el servidor d'aquest ordinador (port 3002; un altre, amb `PORT=...` al davant). Amb el mòbil connectat amb el cable i la "depuració USB" activada (configuració > informació del telèfon > tocar set cops el "número de compilació"; després, opcions per a desenvolupadors):

```bash
~/Library/Android/sdk/platform-tools/adb reverse tcp:3002 tcp:3002
```
```bash
~/Library/Android/sdk/platform-tools/adb install -r android/out/nachos-local.apk
```

`android/compila.sh prova` fa el mateix però amb la web de debò: `nachos-prova.apk` es pot passar al mòbil com qualsevol fitxer. **Necessita que la web amb aquests canvis estigui desplegada.** Les tres versions (local, prova i la de Google Play) poden conviure al mateix mòbil.

Les proves de la sincronització:

```bash
DB_PATH=:memory: bun test --timeout 50000
```

Què s'ha de mirar al mòbil abans de publicar: crispetes d'1 minut amb l'app tancada i la pantalla apagada; pausa, continua i atura des de la notificació; el mateix en mode avió; reiniciar el mòbil amb un plat en marxa. Si el so no arriba, gairebé sempre és l'estalvi de bateria del fabricant: a la informació de l'app, bateria "sense restriccions" (i a Xiaomi, també "inici automàtic").

## Abans de publicar

### 1. El domini i la web
L'app només obre una web, la de `ORIGEN` (a `android/compila.sh`). Per fer-ne una de pròpia, posa-hi el teu domini i canvia l'identificador (`ID`): el de Google Play és únic. La web s'ha de desplegar abans que l'app; si ja hi ha gent que la fa servir, amb una còpia de la base de dades feta abans.

### 2. La clau de pujada
És el que demostra a Google que qui puja l'app ets tu. Es fa un sol cop i demana una contrasenya:

```bash
mkdir -p ~/claus-reheated-nachos
```
```bash
keytool -genkeypair -keystore ~/claus-reheated-nachos/pujada.jks -alias pujada -keyalg RSA -keysize 4096 -validity 10000
```

És fora del repositori, i `android/.gitignore` no deixa entrar-hi cap clau. Guarda'n **dues còpies** en llocs diferents (per exemple, un gestor de contrasenyes i un llapis USB), i la contrasenya al gestor. La clau que signa l'app que rep la gent és una altra, i la guarda Google (*Play App Signing*).

### 3. bundletool
Google Play no vol un APK sinó un AAB, i el fa `bundletool`, una eina de Google (32,5 MB). Es baixa de la [pàgina oficial](https://github.com/google/bundletool/releases) i es desa a `android/claus/bundletool.jar`.

### 4. Privacitat
Google demana una pàgina de privacitat i una adreça que expliqui com eliminar el compte sense tenir l'app. Són la mateixa: `https://<domini>/app/privacitat` i `https://<domini>/app/privacitat#elimina`. Si l'app comença a desar alguna cosa nova, s'ha d'afegir a `public/privacitat.html`.

## Publicar a Google Play, pas a pas

1. **Compte de desenvolupador** a [play.google.com/console](https://play.google.com/console): 25 dòlars, un sol cop, i verificar la identitat amb un document. Cal tenir 18 anys, i un mòbil Android amb l'app "Google Play Console" per demostrar que en tens un. Tria "personal". Al perfil públic hi surten el teu nom legal, el país i un correu: val la pena fer-ne servir un només per a això.
2. **Declaració de comerciant**: pregunta si ets *trader*. Per a una afició sense ingressos, Google diu que és poc probable que ho siguis. Si dius que sí, es publiquen el telèfon i l'adreça.
3. **Crea l'app**: nom "reheated nachos", idioma català, app (no joc), gratuïta (després no es pot fer de pagament).
4. **Compila** i puja `android/out/nachos.aab` a *Proves > Prova interna*:
   ```bash
   android/compila.sh play
   ```
   L'identificador (`ID`) queda fixat per sempre en pujar-la. La prova interna arriba en minuts a fins a 100 persones: és on s'ha de provar primer.
5. **Els enllaços dels correus** (que obrin l'app i no el navegador): a *Integritat de l'app > Signatura* copia l'empremta SHA-256 de la "clau de signatura de l'app" i publica-la al domini, fora de `/app`. Amb nginx:
   ```nginx
   location = /.well-known/assetlinks.json {
       default_type application/json;
       return 200 '[{"relation":["delegate_permission/common.handle_all_urls"],"target":{"namespace":"android_app","package_name":"cat.microones.reheated_nachos","sha256_cert_fingerprints":["AQUÍ L EMPREMTA"]}}]';
   }
   ```
   Sense això tot funciona igual, però els enllaços s'obren al navegador.
6. **Contingut de l'app** (el formulari llarg):
   - política de privacitat: `https://<domini>/app/privacitat`;
   - accés: cal compte, així que has de donar a qui ho revisa un compte de prova (creat a posta, no el teu ni el demo, que entra sense contrasenya);
   - anuncis: no; públic: 13 anys o més (si hi poses menors, hi ha normes més estrictes);
   - seguretat de les dades: es recullen correu, nom, foto, contingut de l'usuari i activitat a l'app; van xifrades (https); no es comparteixen amb tercers; es poden esborrar (`https://<domini>/app/privacitat#elimina`);
   - **alarmes exactes**: l'app no fa servir `USE_EXACT_ALARM`, que Google només deixa als despertadors i calendaris, sinó `SCHEDULE_EXACT_ALARM`. A partir d'Android 14 ve desactivat i el dona l'usuari: configuració, "permet que soni a l'hora justa". Sense, amb l'app tancada, el so pot arribar uns minuts tard.
7. **Fitxa**: categoria **Productivitat** (és un cronòmetre, no una app de menjar) i etiquetes de temporitzador, gestió del temps i estudi, segons les que ofereixi la llista; descripció breu i completa (ja escrites a [fitxa-google-play.md](fitxa-google-play.md)), icona de 512 × 512 (`logos/icona-google-play.png`), una imatge de 1024 × 500 (`logos/fitxa-google-play.png`) i de 2 a 8 captures del mòbil (el costat llarg, com a màxim 2,3 vegades el curt).
8. **Prova tancada**: amb un compte personal nou, Google exigeix **12 persones apuntades durant 14 dies seguits** abans de deixar publicar per a tothom. Crea la prova, afegeix-hi els correus de Google i envia'ls l'enllaç. Val més apuntar-ne 15 o més, per si algú se'n va.
9. **Demana accés a producció**: unes preguntes sobre com ha anat la prova. Després, *Producció > Crea una versió*. La revisió pot trigar uns quants dies.

**Una altra via, o a més a més**: un cop pujada, a *Explorador de paquets* es pot baixar l'APK signat per Google i penjar-lo a la web. És la mateixa app, i s'actualitza des de Play. Fora de Play, Android demana permís per instal·lar "apps desconegudes", i a partir del 2027 Google anirà exigint a tot el món que qui l'ha feta estigui verificat (amb el compte de Play ja ho estàs).

## La icona
`public/icona-maskable-512.png` (també la de la web instal·lada). Cada mòbil la retalla amb la seva forma, i per això el dibuix hi és més petit que al favicon i centrat, dins d'un cercle de 29 dp de radi (Google en demana 33 com a màxim). La de la fitxa de Google Play és una altra, `logos/icona-google-play.png` (allà només s'arrodoneixen les cantonades). Les fa totes dues `logos/icona-maskable.py`; si es canvia el logo, s'ha de tornar a executar i publicar una versió nova de l'app.

## Publicar una versió nova
1. A `android/compila.sh`, apuja `VERSIO` (sempre un número més gran) i `NOM_VERSIO`.
2. `android/compila.sh play` i puja-la a la prova interna; prova-la.
3. Passa-la a producció amb un **llançament gradual** (20 %, i l'endemà la resta).

**Un cop l'any**, cap a l'agost, Google apuja la versió d'Android que s'ha de fer servir. Ara cal la 36, i és la que hi ha. S'instal·la la plataforma nova, es canvien `36` a `compila.sh` i `targetSdkVersion` a `AndroidManifest.xml`, es llegeixen els canvis de comportament i es repeteixen les proves. Si no es fa, l'app continua funcionant, però no es pot actualitzar i deixa de sortir als mòbils més nous.

## Si passa alguna cosa
- **La web nova falla**: es desplega l'anterior. L'app la segueix de seguida; no cal tocar res a Play.
- **Una versió de l'app surt malament**: a Play, atura el llançament. Qui ja la té no pot tornar enrere: cal pujar-ne una de corregida amb un número més gran.
- **Perds la clau de pujada o la contrasenya**: a *Integritat de l'app > Signatura*, "demana restablir la clau de pujada", amb una clau nova. No es perd res: la que signa l'app la té Google.
- **Perds el compte de Google**: això sí que és greu, perquè sense el compte no es pot actualitzar. Verificació en dos passos i codis de recuperació ben desats.
- **Canvies de domini**: cal una versió nova, perquè l'app només confia en el seu (`ORIGEN`). Deixa el vell funcionant mentre la gent s'actualitza.

## D'on surten les normes
Consultades el 22 de desembre del 2026; canvien sovint, val la pena tornar-les a mirar:
[versió d'Android](https://support.google.com/googleplay/android-developer/answer/11926878),
[prova de 12 persones](https://support.google.com/googleplay/android-developer/answer/14151465),
[alarmes exactes](https://support.google.com/googleplay/android-developer/answer/16558241),
[signatura](https://support.google.com/googleplay/android-developer/answer/9842756),
[eliminar el compte](https://support.google.com/googleplay/android-developer/answer/13327111),
[dades públiques](https://support.google.com/googleplay/android-developer/answer/13628312),
[comerciant](https://support.google.com/googleplay/android-developer/answer/17594752),
[notificacions en directe](https://developer.android.com/develop/ui/views/notifications/live-update).
