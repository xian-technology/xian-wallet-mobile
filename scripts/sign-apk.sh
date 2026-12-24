#!/usr/bin/env bash
# Signs a release APK: sign-apk.sh <unsigned.apk> <signed.apk> <version>
#
# XIAN_ANDROID_KEYSTORE_BASE64    the PKCS12 keystore with the one release key
# XIAN_ANDROID_KEYSTORE_PASSWORD  its password
# XIAN_ANDROID_CERT_SHA256        the certificate every release must carry: Android
#                                 takes no update that is signed with another key
set -euo pipefail
unsigned="$1" signed="$2" version="$3"
for name in XIAN_ANDROID_KEYSTORE_BASE64 XIAN_ANDROID_KEYSTORE_PASSWORD XIAN_ANDROID_CERT_SHA256; do
  [[ -n "${!name:-}" ]] || { echo "$name is not set" >&2; exit 1; }
done
tools="$(find "${ANDROID_HOME:?ANDROID_HOME is not set}/build-tools" -mindepth 1 -maxdepth 1 | sort -V | tail -1)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

"$tools/aapt2" dump badging "$unsigned" > "$work/badging"
grep -q "^package: .* versionName='$version'" "$work/badging" || {
  echo "the APK is not version $version" >&2
  exit 1
}
(umask 077 && printf %s "$XIAN_ANDROID_KEYSTORE_BASE64" | base64 --decode > "$work/release.p12")
"$tools/zipalign" -c -P 16 4 "$unsigned"
"$tools/apksigner" sign --ks "$work/release.p12" --ks-pass env:XIAN_ANDROID_KEYSTORE_PASSWORD \
  --out "$work/signed.apk" "$unsigned"
"$tools/apksigner" verify --print-certs "$work/signed.apk" > "$work/certificates"
grep -qi "certificate SHA-256 digest: $XIAN_ANDROID_CERT_SHA256\$" "$work/certificates" || {
  echo "the APK would carry another certificate than earlier releases" >&2
  exit 1
}
mv "$work/signed.apk" "$signed"
echo "signed $signed"
