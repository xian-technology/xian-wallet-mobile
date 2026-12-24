#!/usr/bin/env bash
# Signs a tiny APK with throwaway keys. Needs an Android SDK and a JDK.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
sdk="${ANDROID_HOME:?ANDROID_HOME is not set}"
tools="$(find "$sdk/build-tools" -mindepth 1 -maxdepth 1 | sort -V | tail -1)"
platform="$(find "$sdk/platforms" -mindepth 1 -maxdepth 1 | sort -V | tail -1)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

export XIAN_ANDROID_KEYSTORE_PASSWORD="throwaway-password"
key() {
  keytool -genkeypair -keystore "$work/$1.p12" -storetype PKCS12 -alias "$1" -keyalg RSA -keysize 2048 \
    -validity 2 -dname "CN=$1" -storepass "$XIAN_ANDROID_KEYSTORE_PASSWORD" 2>/dev/null
}
fingerprint() {
  keytool -exportcert -keystore "$work/$1.p12" -alias "$1" -storepass "$XIAN_ANDROID_KEYSTORE_PASSWORD" 2>/dev/null |
    openssl dgst -sha256 -r | cut -d' ' -f1
}
fail() { echo "FAIL: $1" >&2; exit 1; }
refuses() {
  local why="$1"; shift
  rm -f "$work/out.apk"
  if "$@" >"$work/log" 2>&1; then fail "signed although $why"; fi
  [[ ! -e "$work/out.apk" ]] || fail "left an APK behind although $why"
  echo "ok: refuses when $why"
}

cat > "$work/AndroidManifest.xml" <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="org.xian.test"
  android:versionCode="1" android:versionName="1.2.3">
  <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="34" /><application />
</manifest>
XML
"$tools/aapt2" link -o "$work/raw.apk" -I "$platform/android.jar" --manifest "$work/AndroidManifest.xml"
"$tools/zipalign" -P 16 4 "$work/raw.apk" "$work/in.apk"
key release
key other
export XIAN_ANDROID_CERT_SHA256 XIAN_ANDROID_KEYSTORE_BASE64
XIAN_ANDROID_CERT_SHA256="$(fingerprint release)"
XIAN_ANDROID_KEYSTORE_BASE64="$(base64 < "$work/release.p12")"

sign=("$here/sign-apk.sh" "$work/in.apk" "$work/out.apk")
"${sign[@]}" 1.2.3 >"$work/log" 2>&1 || { cat "$work/log"; fail "did not sign"; }
"$tools/apksigner" verify --print-certs "$work/out.apk" > "$work/certificates"
grep -q "$XIAN_ANDROID_CERT_SHA256" "$work/certificates" || fail "other certificate"
echo "ok: signs with the release key"
if grep -q "$XIAN_ANDROID_KEYSTORE_PASSWORD" "$work/log"; then fail "printed the password"; fi

refuses "the APK is another version" "${sign[@]}" 1.2.4
refuses "the key is another one" env XIAN_ANDROID_KEYSTORE_BASE64="$(base64 < "$work/other.p12")" "${sign[@]}" 1.2.3
refuses "the password is wrong" env XIAN_ANDROID_KEYSTORE_PASSWORD=wrong-password "${sign[@]}" 1.2.3
refuses "the key is missing" env XIAN_ANDROID_KEYSTORE_BASE64= "${sign[@]}" 1.2.3
grep -q XIAN_ANDROID_KEYSTORE_BASE64 "$work/log" || fail "does not name the missing secret"
