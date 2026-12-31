#!/bin/bash
# Compila l'app d'Android, només amb les eines de l'SDK (sense Gradle ni Android Studio). Ús:
#   android/compila.sh local   nachos-local.apk: obre el servidor d'aquest ordinador (PORT, 3002 si no es diu), pel cable
#   android/compila.sh prova   nachos-prova.apk: obre la web de debò; es pot tenir alhora que la de Google Play
#   (la web de debò és ORIGEN; per compilar-la per a un altre domini: ORIGEN=https://nachos.exemple.cat android/compila.sh prova)
#   android/compila.sh play    nachos.aab: el fitxer per pujar a Google Play (demana la contrasenya de la clau de pujada)
set -euo pipefail
# s'apuja cada cop que es puja una versió a Google Play (el número, sempre més gran que l'anterior)
VERSIO=6
NOM_VERSIO=1.0.5

MENA=${1:-}
cd "$(dirname "$0")"
SDK=${ANDROID_HOME:-$HOME/Library/Android/sdk}
[ -d "$SDK" ] || SDK=$HOME/Android/Sdk   # Linux
EINES=$SDK/build-tools/36.0.0
PLATAFORMA=$SDK/platforms/android-36/android.jar
for J in "${JAVA_HOME:-}" /opt/homebrew/opt/openjdk /opt/homebrew/opt/openjdk@27; do [ -n "$J" ] && [ -x "$J/bin/javac" ] && export JAVA_HOME=$J PATH=$J/bin:$PATH && break; done
ID=cat.microones.reheated_nachos
ORIGEN=${ORIGEN:-https://reheated-nachos.microones.cat}
DOMINI=${ORIGEN#https://}   # els enllaços dels correus que obren l'app
NOM="reheated nachos"
LOCAL=false PROVES=false
case $MENA in
	local) ID=$ID.local NOM="nachos local" ORIGEN=http://localhost:${PORT:-3002} LOCAL=true PROVES=true ;;
	prova) ID=$ID.prova NOM="nachos prova" ;;
	play) ;;
	*) sed -n '2,7p' "$0"; exit 1 ;;
esac

O=out/$MENA
rm -rf "$O"; mkdir -p "$O"/{gen/cat/microones/reheatednachos,cls,res/raw,res/drawable-nodpi}
# els dibuixos i els sons són els de la web
cp ../public/so-acabat.mp3 "$O/res/raw/acabat.mp3"; cp ../public/so-ding.mp3 "$O/res/raw/ding.mp3"
cp ../public/insignia-96.png "$O/res/drawable-nodpi/insignia.png"; cp ../public/icona-maskable-512.png "$O/res/drawable-nodpi/icona_gran.png"
sed -e "s/@LABEL@/$NOM/" -e "s/@LOCAL@/$LOCAL/" -e "s/@DOMINI@/$DOMINI/" AndroidManifest.xml > "$O/AndroidManifest.xml"
echo "package cat.microones.reheatednachos; class BuildConfig { static final String ORIGEN = \"$ORIGEN\"; static final boolean PROVES = $PROVES; }" > "$O/gen/cat/microones/reheatednachos/BuildConfig.java"

"$EINES/aapt2" compile --dir res -o "$O/res1.zip"
"$EINES/aapt2" compile --dir "$O/res" -o "$O/res2.zip"
enllaca() {
	"$EINES/aapt2" link -I "$PLATAFORMA" --manifest "$O/AndroidManifest.xml" --rename-manifest-package "$ID" --java "$O/gen" \
		--version-code $VERSIO --version-name $NOM_VERSIO --auto-add-overlay "$@" "$O/res1.zip" "$O/res2.zip"
}
[ "$MENA" = play ] && enllaca --proto-format -o "$O/base.zip" || enllaca $([ $PROVES = true ] && echo --debug-mode) -o "$O/a.apk"
find src "$O/gen" -name '*.java' > "$O/fonts.txt"
javac --release 17 -nowarn -Xlint:-options,-deprecation -encoding UTF-8 -cp "$PLATAFORMA" -d "$O/cls" @"$O/fonts.txt" 2>&1 | grep -v '^Note:' || true
"$EINES/d8" --release --lib "$PLATAFORMA" --min-api 29 --output "$O" $(find "$O/cls" -name '*.class')
[ -f "$O/classes.dex" ]

if [ "$MENA" = play ]; then
	EMPAQUETADOR=${BUNDLETOOL:-$PWD/claus/bundletool.jar}
	CLAU=${CLAU_PUJADA:-$HOME/claus-reheated-nachos/pujada.jks}
	[ -f "$EMPAQUETADOR" ] || { echo "Falta bundletool.jar (docs/android.md, \"publicar\")"; exit 1; }
	[ -f "$CLAU" ] || { echo "Falta la clau de pujada a $CLAU (docs/android.md, \"publicar\")"; exit 1; }
	mkdir -p "$O/base/manifest" "$O/base/dex"
	(cd "$O/base" && unzip -q ../base.zip && mv AndroidManifest.xml manifest/ && cp ../classes.dex dex/ && zip -qr ../modul.zip .)
	java -jar "$EMPAQUETADOR" build-bundle --modules="$O/modul.zip" --output="$O/nachos.aab"
	jarsigner -keystore "$CLAU" -sigalg SHA256withRSA -digestalg SHA-256 "$O/nachos.aab" pujada
	mv "$O/nachos.aab" out/nachos.aab; ls -lh out/nachos.aab
else
	(cd "$O" && zip -qj a.apk classes.dex)
	"$EINES/zipalign" -f 4 "$O/a.apk" "$O/b.apk"
	# una clau només per a les proves (no serveix per a Google Play)
	mkdir -p claus
	[ -f claus/prova.jks ] || keytool -genkeypair -keystore claus/prova.jks -storepass android -alias prova -keyalg RSA -keysize 2048 -dname CN=prova -validity 10000 2>/dev/null
	"$EINES/apksigner" sign --ks claus/prova.jks --ks-pass pass:android --out "out/nachos-$MENA.apk" "$O/b.apk" 2>/dev/null
	ls -lh "out/nachos-$MENA.apk"
fi
