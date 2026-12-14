#!/usr/bin/env bash
set -euo pipefail

# Generates a permanent Android release signing keystore outside this git repository
# and prints the exact SHA-256 fingerprint + GitHub Secrets values without storing
# any private key material in source control.

KEY_DIR="${ANDROID_KEY_DIR:-$HOME/.android-keys}"
KEYSTORE_PATH="${KEYSTORE_PATH:-$KEY_DIR/zadalmuslim-release.jks}"
KEY_ALIAS="${KEY_ALIAS:-zadalmuslim}"
KEYSTORE_PASSWORD="${KEYSTORE_PASSWORD:-}"
KEY_PASSWORD="${KEY_PASSWORD:-}"

if ! command -v keytool >/dev/null 2>&1; then
  echo "Error: JDK 'keytool' is required. Install OpenJDK 17+ and retry." >&2
  exit 1
fi

mkdir -p "$KEY_DIR"
chmod 700 "$KEY_DIR"

if [ -f "$KEYSTORE_PATH" ]; then
  echo "Keystore already exists at: $KEYSTORE_PATH"
  echo "Refusing to overwrite an existing signing key."
  exit 1
fi

if [ -z "$KEYSTORE_PASSWORD" ]; then
  if command -v openssl >/dev/null 2>&1; then
    KEYSTORE_PASSWORD=$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9' | head -c 24)
  else
    KEYSTORE_PASSWORD=$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 24)
  fi
fi

if [ -z "$KEY_PASSWORD" ]; then
  KEY_PASSWORD="$KEYSTORE_PASSWORD"
fi

keytool -genkeypair -v \
  -keystore "$KEYSTORE_PATH" \
  -storetype PKCS12 \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000 \
  -alias "$KEY_ALIAS" \
  -storepass "$KEYSTORE_PASSWORD" \
  -keypass "$KEY_PASSWORD" \
  -dname "CN=Zad Al-Muslim, OU=Mobile, O=Zad Al-Muslim, L=Riyadh, C=SA"

chmod 600 "$KEYSTORE_PATH"

SHA256=$(keytool -list -v -keystore "$KEYSTORE_PATH" -alias "$KEY_ALIAS" -storepass "$KEYSTORE_PASSWORD" \
  | grep -E 'SHA256:|SHA-256:' | head -n1 | sed -E 's/.*SHA-?256:\s*//' | tr -d '[:space:]' | tr '[:lower:]' '[:upper:]')

if base64 --help 2>&1 | grep -q -- '-w'; then
  KEYSTORE_B64=$(base64 -w 0 "$KEYSTORE_PATH")
else
  KEYSTORE_B64=$(base64 < "$KEYSTORE_PATH" | tr -d '\n')
fi

cat <<INFO

====================================================================
Zad Al-Muslim TWA Signing Key Created Successfully
====================================================================
Package Name : com.zadalmuslim.app
Keystore File: $KEYSTORE_PATH (KEEP PRIVATE - NEVER COMMIT TO GIT)

1) Vercel Environment Variable (Project Settings -> Environment Variables):
   TWA_SHA256_FINGERPRINT=$SHA256

2) GitHub Repository Secrets (Settings -> Secrets and variables -> Actions):
   ANDROID_KEYSTORE_PASSWORD = $KEYSTORE_PASSWORD
   ANDROID_KEY_ALIAS         = $KEY_ALIAS
   ANDROID_KEY_PASSWORD      = $KEY_PASSWORD
   ANDROID_KEYSTORE_BASE64   = $KEYSTORE_B64
====================================================================
INFO
