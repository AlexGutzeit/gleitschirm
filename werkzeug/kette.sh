#!/bin/bash
# kette.sh <gebiet> [schritte …] – Datenkette eines Gebiets in der richtigen Reihenfolge, jeder Schritt mit eigenem Protokoll.
# Ohne Schritte: alle. Beispiel nur Bilder: werkzeug/kette.sh koessen bilder schnee farbe haus_bild naht fernsicht
# Voraussetzung: werkzeug/gebiete/<gebiet>.json, amtliche Höhengitter (bayern_dgm.mjs, suedtirol_dgm.mjs …), OSM-Auszüge unter quellen/osm/,
# farbangleich.json (für ein neues Gebiet zuerst python3 -I werkzeug/luftbild.py <gebiet>).
# Alles steht in einer Klammer: Die Shell liest sie ganz, bevor sie anfängt; so darf die Datei geändert werden, während ein Lauf läuft.
{
set -eu -o pipefail
cd "$(dirname "$0")/.."; g=$1; shift
D=${GLEITSCHIRM_DATEN:-$HOME/.local/share/gleitschirm-daten}; P=$D/arbeit/protokoll; mkdir -p "$P"
declare -A AUSZUG=([voralpen]=schwaben,oberbayern,tuebingen-regbez [innviertel]=oberbayern,niederbayern,austria [koessen]=oberbayern,austria [allgaeu]=schwaben,oberbayern,austria [tegernsee]=oberbayern,austria [salzburg]=oberbayern,austria [tauern]=austria,nord-est [vorarlberg]=austria,switzerland,liechtenstein,schwaben [meran]=austria,switzerland,nord-est [gardasee]=nord-est,nord-ovest [kaernten]=austria,slovenia [julisch]=slovenia,nord-est [pustertal]=austria,nord-est [grappa]=nord-est [zentralschweiz]=switzerland [bernina]=switzerland,nord-ovest [bergamo]=nord-ovest [tessin]=switzerland,nord-ovest [ennstal]=austria [bodensee]=tuebingen-regbez,freiburg-regbez,switzerland,austria,schwaben)
alle=(gebiet hoehen bedeckung wald haus wasser bilder schnee dunst bloecke schatten farbe haus_bild naht fernsicht)
(($#)) || set -- "${alle[@]}"
# Liegen die Rohdaten (quellen/, bild-roh/) auf einem anderen Rechner, bindet ./rohdaten.sh sie ein. Ausgehängt wird am Ende nur, was diese Kette
# selbst eingebunden hat, und nur, wenn keine andere mehr rechnet (geteilte Sperre)
if [ -x ./rohdaten.sh ] && [ -L "$D/quellen" ]; then
  exec 9> "$D/arbeit/rohdaten.sperre"; flock -s 9; selbst=0; [ -d "$D/quellen" ] || selbst=1; ./rohdaten.sh an 9>&-
  trap '[ $selbst = 0 ] || { flock -u 9; flock -xn 9 && ./rohdaten.sh aus 9>&-; } || true' EXIT
fi
for s in "$@"; do
  t=$SECONDS; echo "$(date +%H:%M) $g $s"
  case $s in
    gebiet)    node werkzeug/gebiet.mjs "$g" ;;
    hoehen)    nice node --max-old-space-size=1500 werkzeug/hoehen.mjs "$g" ;;
    bedeckung) nice node --max-old-space-size=1500 werkzeug/bedeckung.mjs "$g" ;;
    wald)      nice node --max-old-space-size=1500 werkzeug/wald.mjs "$g" ;;
    haus)      nice node --max-old-space-size=2500 werkzeug/haeuser.mjs "$g" --auszug="${AUSZUG[$g]}" ;;
    wasser)    nice python3 -I werkzeug/wasser.py "$g" ;;
    bilder)    nice python3 -I werkzeug/luftbild.py "$g" --ergaenzen && { ! grep -q "\"loecher\"" "werkzeug/gebiete/$g.json" || nice python3 -I werkzeug/luftloch.py "$g"; } ;;
    schnee)    nice python3 -I werkzeug/schnee.py "$g" ;;
    dunst)     if grep -q '"slowenien"' "werkzeug/gebiete/$g.json"; then nice python3 -I werkzeug/dunstfeld.py; fi ;;      # örtlicher Dunst einzelner Bildquellen, über alle Gebiete (3 min)
    bloecke)   nice python3 -I werkzeug/bloecke.py "$g" ;;      # rechnet über alle Gebiete (≈ 5 min); danach jedes Gebiet mit schatten farbe … neu
    schatten)  nice python3 -I werkzeug/farbe.py "$g" --nur-dunst && nice python3 -I werkzeug/schatten.py "$g" ;;
    farbe)     nice python3 -I werkzeug/seefarbe.py && nice python3 -I werkzeug/farbe.py "$g" ;;      # Seefarben über alle Gebiete (8 s), braucht dunst.json aus „schatten“
    haus_bild) nice python3 -I werkzeug/haeuser_bild.py "$g" ;;
    naht)      if grep -q "\"$g\"" werkzeug/naehte.json; then nice python3 -I werkzeug/naht.py "$g"; fi ;;
    fernsicht) nice python3 -I werkzeug/fernsicht.py "$g" ;;
    *) echo "unbekannter Schritt $s"; exit 2 ;;
  esac > "$P/$g-$s.log" 2>&1 || { echo "  FEHLER, siehe $P/$g-$s.log"; tail -3 "$P/$g-$s.log"; exit 1; }
  echo "  $((SECONDS - t)) s: $(tail -1 "$P/$g-$s.log" | cut -c1-200)"
done
exit 0
}
