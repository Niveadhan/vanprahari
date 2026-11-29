#!/bin/bash
# Prepares the Android (Capacitor) project from the web app in the repository root.
# Used by .github/workflows/android.yml.  Usage: bash prepare.sh <build-number>
set -euo pipefail
RUN="${1:-1}"
cd "$(dirname "$0")"
rm -rf www && mkdir -p www
cp ../index.html ../dashboard.html ../config.js ../lamta.js ../manifest.json www/
cp -r ../icons www/
echo "window.MPP_NATIVE = true;" > www/native.js
sed -i 's#<script src="config.js"></script>#<script src="native.js"></script>\n<script src="config.js"></script>#' www/index.html www/dashboard.html
[ -d android ] || npx cap add android
npx cap sync android

M=android/app/src/main/AndroidManifest.xml
for p in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION CAMERA; do
  grep -q "android.permission.$p\"" "$M" || sed -i "s#</manifest>#    <uses-permission android:name=\"android.permission.$p\" />\n</manifest>#" "$M"
done
grep -q 'android.hardware.camera"' "$M" || sed -i 's#</manifest>#    <uses-feature android:name="android.hardware.camera" android:required="false" />\n    <uses-feature android:name="android.hardware.location.gps" android:required="false" />\n</manifest>#' "$M"

G=android/app/build.gradle
sed -i -E "s/versionCode [0-9]+/versionCode ${RUN}/; s/versionName \"[^\"]*\"/versionName \"1.3.${RUN}\"/" "$G"

# app icon (legacy icons on all Android versions) and splash screen
RES=android/app/src/main/res
rm -rf "$RES/mipmap-anydpi-v26"
for d in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  n=${d%%:*}; s=${d##*:}; mkdir -p "$RES/mipmap-$n"
  convert ../icons/icon-512.png -resize ${s}x${s} "$RES/mipmap-$n/ic_launcher.png"
  cp "$RES/mipmap-$n/ic_launcher.png" "$RES/mipmap-$n/ic_launcher_round.png"
  rm -f "$RES/mipmap-$n/ic_launcher_foreground.png"
done
for f in $(find "$RES" -name 'splash.png'); do
  WH=$(identify -format '%w %h' "$f"); W=${WH% *}; H=${WH#* }
  S=$(( (W < H ? W : H) * 60 / 100 ))
  convert ../icons/logo-full.jpg -resize ${S}x${S} -background '#1c3726' -gravity center -extent ${W}x${H} "$f"
done
echo "Prepared MP-Patrol Android project, version 1.3.${RUN}"
