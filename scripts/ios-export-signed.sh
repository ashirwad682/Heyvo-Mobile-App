#!/usr/bin/env bash
set -euo pipefail

# Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
# Proprietary Software — HEYVO Mobile Application.
#
# Archives and exports a signed HEYVO iOS IPA using an Apple Distribution (or
# Apple Development) certificate (.p12) and provisioning profile (.mobileprovision).
# Works both in GitHub Actions CI (via base64 secrets) and locally on macOS.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MOBILE_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
IOS_DIR="$MOBILE_ROOT/ios"
VERSION="${1:-$(node -p "require('$MOBILE_ROOT/package.json').version")}"
OUT_DIR="${OUT_DIR:-$MOBILE_ROOT}"
BUNDLE_ID="com.heyvo.app"

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/heyvo-ios-sign.XXXXXX")"
KEYCHAIN_PATH="$WORK_DIR/heyvo-signing.keychain-db"
KEYCHAIN_CREATED=0
INSTALLED_PROFILES=()
ORIG_KEYCHAINS=()

cleanup() {
  if [ "${KEYCHAIN_CREATED:-0}" -eq 1 ]; then
    security delete-keychain "$KEYCHAIN_PATH" >/dev/null 2>&1 || true
    if [ "${#ORIG_KEYCHAINS[@]}" -gt 0 ]; then
      security list-keychains -d user -s "${ORIG_KEYCHAINS[@]}" >/dev/null 2>&1 || true
    fi
  fi
  for p in "${INSTALLED_PROFILES[@]:-}"; do
    rm -f "$p" >/dev/null 2>&1 || true
  done
  rm -rf "$WORK_DIR" >/dev/null 2>&1 || true
}
trap cleanup EXIT

P12_FILE="$WORK_DIR/cert.p12"
PROFILE_FILE="$WORK_DIR/profile.mobileprovision"

if [ -n "${APPLE_BUILD_CERTIFICATE_BASE64:-}" ]; then
  printf '%s' "$APPLE_BUILD_CERTIFICATE_BASE64" | base64 --decode > "$P12_FILE"
elif [ -n "${APPLE_CERTIFICATE_PATH:-}" ] && [ -f "${APPLE_CERTIFICATE_PATH}" ]; then
  cp "${APPLE_CERTIFICATE_PATH}" "$P12_FILE"
else
  echo "ERROR: Missing iOS signing certificate." >&2
  echo "Set APPLE_BUILD_CERTIFICATE_BASE64 (+ APPLE_P12_PASSWORD) or APPLE_CERTIFICATE_PATH." >&2
  exit 1
fi

if [ -z "${APPLE_P12_PASSWORD+x}" ]; then
  echo "ERROR: APPLE_P12_PASSWORD must be set (use empty string only if the .p12 has no passphrase)." >&2
  exit 1
fi

if [ -n "${APPLE_PROVISIONING_PROFILE_BASE64:-}" ]; then
  printf '%s' "$APPLE_PROVISIONING_PROFILE_BASE64" | base64 --decode > "$PROFILE_FILE"
elif [ -n "${APPLE_PROVISIONING_PROFILE_PATH:-}" ] && [ -f "${APPLE_PROVISIONING_PROFILE_PATH}" ]; then
  cp "${APPLE_PROVISIONING_PROFILE_PATH}" "$PROFILE_FILE"
else
  echo "ERROR: Missing iOS provisioning profile (.mobileprovision)." >&2
  echo "Set APPLE_PROVISIONING_PROFILE_BASE64 or APPLE_PROVISIONING_PROFILE_PATH." >&2
  exit 1
fi

DECODED_PROFILE="$WORK_DIR/profile.plist"
security cms -D -i "$PROFILE_FILE" > "$DECODED_PROFILE"

PROFILE_UUID="$(/usr/libexec/PlistBuddy -c 'Print :UUID' "$DECODED_PROFILE")"
PROFILE_NAME="$(/usr/libexec/PlistBuddy -c 'Print :Name' "$DECODED_PROFILE")"
PROFILE_TEAM_ID="$(/usr/libexec/PlistBuddy -c 'Print :TeamIdentifier:0' "$DECODED_PROFILE")"
PROFILE_APP_ID="$(/usr/libexec/PlistBuddy -c 'Print :Entitlements:application-identifier' "$DECODED_PROFILE")"
PROFILE_APS="$(/usr/libexec/PlistBuddy -c 'Print :Entitlements:aps-environment' "$DECODED_PROFILE" 2>/dev/null || true)"
HAS_ALL_DEVICES="$(/usr/libexec/PlistBuddy -c 'Print :ProvisionsAllDevices' "$DECODED_PROFILE" 2>/dev/null || true)"
HAS_DEVICE_LIST="$(/usr/libexec/PlistBuddy -c 'Print :ProvisionedDevices:0' "$DECODED_PROFILE" 2>/dev/null || true)"
GET_TASK_ALLOW="$(/usr/libexec/PlistBuddy -c 'Print :Entitlements:get-task-allow' "$DECODED_PROFILE" 2>/dev/null || true)"

TEAM_ID="${APPLE_TEAM_ID:-$PROFILE_TEAM_ID}"
EXPECTED_EXACT_APP_ID="${TEAM_ID}.${BUNDLE_ID}"
EXPECTED_WILDCARD_APP_ID="${TEAM_ID}.*"

if [ "$PROFILE_APP_ID" != "$EXPECTED_EXACT_APP_ID" ] && [ "$PROFILE_APP_ID" != "$EXPECTED_WILDCARD_APP_ID" ]; then
  echo "ERROR: Provisioning profile application-identifier ($PROFILE_APP_ID) does not match $EXPECTED_EXACT_APP_ID." >&2
  exit 1
fi

# Infer export method & certificate selector when not explicitly overridden
if [ -n "${APPLE_EXPORT_METHOD:-}" ]; then
  EXPORT_METHOD="$APPLE_EXPORT_METHOD"
elif [ "$HAS_ALL_DEVICES" = "true" ]; then
  EXPORT_METHOD="enterprise"
elif [ "$GET_TASK_ALLOW" = "true" ]; then
  EXPORT_METHOD="debugging"
elif [ -n "$HAS_DEVICE_LIST" ]; then
  EXPORT_METHOD="release-testing"
else
  EXPORT_METHOD="app-store-connect"
fi

if [ "$EXPORT_METHOD" = "debugging" ]; then
  SIGN_IDENTITY="Apple Development"
else
  SIGN_IDENTITY="Apple Distribution"
fi

echo "==> Provisioning Profile: $PROFILE_NAME ($PROFILE_UUID)"
echo "==> Team ID: $TEAM_ID | App ID: $PROFILE_APP_ID | Method: $EXPORT_METHOD"

# Save current user keychains cleanly and isolate build signing in temporary keychain
while IFS= read -r kc; do
  kc_clean="$(printf '%s' "$kc" | sed -e 's/^[[:space:]]*//' -e 's/^"//' -e 's/"$//')"
  if [ -n "$kc_clean" ]; then
    ORIG_KEYCHAINS+=("$kc_clean")
  fi
done < <(security list-keychains -d user)

KEYCHAIN_PASS="$(openssl rand -base64 24)"
security create-keychain -p "$KEYCHAIN_PASS" "$KEYCHAIN_PATH"
KEYCHAIN_CREATED=1
security set-keychain-settings -lut 3600 "$KEYCHAIN_PATH"
security unlock-keychain -p "$KEYCHAIN_PASS" "$KEYCHAIN_PATH"
security list-keychains -d user -s "$KEYCHAIN_PATH" "${ORIG_KEYCHAINS[@]}"
security import "$P12_FILE" -P "$APPLE_P12_PASSWORD" -A -t cert -f pkcs12 -k "$KEYCHAIN_PATH"
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$KEYCHAIN_PASS" "$KEYCHAIN_PATH"

VALID_IDENTITIES="$(security find-identity -v -p codesign "$KEYCHAIN_PATH" | grep -cE 'Apple (Distribution|Development)|iPhone (Distribution|Developer)' || true)"
if [ "$VALID_IDENTITIES" -lt 1 ]; then
  echo "ERROR: Imported .p12 contains no valid iOS signing identity in keychain." >&2
  security find-identity -v -p codesign "$KEYCHAIN_PATH" >&2 || true
  exit 1
fi

# Install profile into both standard and Xcode 16+ locations
for PROFILE_DIR in \
  "$HOME/Library/MobileDevice/Provisioning Profiles" \
  "$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"; do
  mkdir -p "$PROFILE_DIR"
  DEST_PROFILE="$PROFILE_DIR/${PROFILE_UUID}.mobileprovision"
  cp "$PROFILE_FILE" "$DEST_PROFILE"
  INSTALLED_PROFILES+=("$DEST_PROFILE")
done

# Match entitlements aps-environment to the provisioning profile
RUNTIME_ENTITLEMENTS="$IOS_DIR/HEYVO/HEYVO.ci.entitlements"
cp "$IOS_DIR/HEYVO/HEYVO.entitlements" "$RUNTIME_ENTITLEMENTS"
trap 'rm -f "$RUNTIME_ENTITLEMENTS" >/dev/null 2>&1 || true; cleanup' EXIT

if [ -n "$PROFILE_APS" ]; then
  /usr/libexec/PlistBuddy -c "Set :aps-environment $PROFILE_APS" "$RUNTIME_ENTITLEMENTS" 2>/dev/null \
    || /usr/libexec/PlistBuddy -c "Add :aps-environment string $PROFILE_APS" "$RUNTIME_ENTITLEMENTS"
else
  /usr/libexec/PlistBuddy -c "Delete :aps-environment" "$RUNTIME_ENTITLEMENTS" 2>/dev/null || true
fi

RUNTIME_EXPORT_PLIST="$WORK_DIR/ExportOptions.plist"
cp "$IOS_DIR/ExportOptions.plist" "$RUNTIME_EXPORT_PLIST"
/usr/libexec/PlistBuddy -c "Set :method $EXPORT_METHOD" "$RUNTIME_EXPORT_PLIST"
/usr/libexec/PlistBuddy -c "Set :signingCertificate $SIGN_IDENTITY" "$RUNTIME_EXPORT_PLIST"
/usr/libexec/PlistBuddy -c "Add :teamID string $TEAM_ID" "$RUNTIME_EXPORT_PLIST" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Set :teamID $TEAM_ID" "$RUNTIME_EXPORT_PLIST"
/usr/libexec/PlistBuddy -c "Add :provisioningProfiles dict" "$RUNTIME_EXPORT_PLIST" 2>/dev/null || true
/usr/libexec/PlistBuddy -c "Add :provisioningProfiles:${BUNDLE_ID} string ${PROFILE_UUID}" "$RUNTIME_EXPORT_PLIST" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Set :provisioningProfiles:${BUNDLE_ID} ${PROFILE_UUID}" "$RUNTIME_EXPORT_PLIST"

ARCHIVE_PATH="$WORK_DIR/HEYVO.xcarchive"
EXPORT_DIR="$WORK_DIR/export"

cd "$IOS_DIR"
xcodebuild archive \
  -workspace HEYVO.xcworkspace \
  -scheme HEYVO \
  -configuration Release \
  -sdk iphoneos \
  -destination "generic/platform=iOS" \
  -archivePath "$ARCHIVE_PATH" \
  CODE_SIGN_STYLE=Manual \
  DEVELOPMENT_TEAM="$TEAM_ID" \
  PROVISIONING_PROFILE_SPECIFIER="$PROFILE_UUID" \
  CODE_SIGN_IDENTITY="$SIGN_IDENTITY" \
  CODE_SIGN_ENTITLEMENTS="HEYVO/HEYVO.ci.entitlements" \
  ARCHS=arm64 \
  ONLY_ACTIVE_ARCH=NO

xcodebuild -exportArchive \
  -archivePath "$ARCHIVE_PATH" \
  -exportOptionsPlist "$RUNTIME_EXPORT_PLIST" \
  -exportPath "$EXPORT_DIR"

IPA_FOUND="$(find "$EXPORT_DIR" -maxdepth 1 -name '*.ipa' | head -n 1)"
if [ -z "$IPA_FOUND" ] || [ ! -f "$IPA_FOUND" ]; then
  echo "ERROR: Export completed without producing an .ipa artifact." >&2
  exit 1
fi

VERIFY_DIR="$WORK_DIR/verify"
mkdir -p "$VERIFY_DIR"
unzip -q "$IPA_FOUND" -d "$VERIFY_DIR"
APP_BUNDLE="$(find "$VERIFY_DIR/Payload" -maxdepth 1 -name '*.app' | head -n 1)"
if [ -z "$APP_BUNDLE" ]; then
  echo "ERROR: Exported IPA does not contain a Payload/*.app bundle." >&2
  exit 1
fi

echo "==> Verifying strict Apple code signature..."
codesign --verify --deep --strict --verbose=2 "$APP_BUNDLE"
SIGN_INFO="$(codesign -dvv "$APP_BUNDLE" 2>&1)"
echo "$SIGN_INFO" | grep -E "Authority=|TeamIdentifier=|Identifier="

if echo "$SIGN_INFO" | grep -q "Signature=adhoc"; then
  echo "ERROR: Exported iOS app is adhoc-signed instead of Apple-signed." >&2
  exit 1
fi

TARGET_IPA="$OUT_DIR/HEYVO-iOS-v${VERSION}.ipa"
TARGET_SHA="$OUT_DIR/HEYVO-iOS-v${VERSION}.ipa.sha256"
cp "$IPA_FOUND" "$TARGET_IPA"
(cd "$OUT_DIR" && shasum -a 256 "$(basename "$TARGET_IPA")" > "$(basename "$TARGET_SHA")")

echo "==> Signed IPA ready: $TARGET_IPA"
echo "==> Checksum ready:   $TARGET_SHA"
