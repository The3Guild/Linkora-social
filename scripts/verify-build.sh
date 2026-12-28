#!/usr/bin/env bash
# Independent end-to-end provenance check:
#   1. Verify committed source archive sha256 == source_sha256 embedded on-chain.
#   2. Extract archive to a clean temp dir and build from scratch with --locked.
#   3. Fetch the Wasm actually deployed at LINKORA_CONTRACT_ID from Stellar testnet.
#   4. Assert byte-for-byte equality (cmp) and matching sha256.
#
# Usage:
#   bash scripts/verify-build.sh
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ARCHIVE="$ROOT_DIR/contracts/artifacts/linkora-social-source.tar.gz"

CONTRACT_ID="${LINKORA_CONTRACT_ID:-CBLY4CTFEXNRDZQRJ67WMCXEP36SVD73T6L6FGWYBXQ5HWX5POSPDTWU}"
NETWORK="${STELLAR_NETWORK:-testnet}"
EXPECTED_WASM_SHA256="fe76f71bd20a254649bfe20117bc951ded69d8ff435e8f6158117ec5ddf4299e"
EXPECTED_SOURCE_SHA256="84fd900e768f6ee2e49c10d4756e3df82d8dca562f922dffa619ab34b4540362"

if ! command -v stellar >/dev/null 2>&1; then
  echo "Error: 'stellar' CLI not found on PATH (needed for rebuild and on-chain fetch)." >&2
  echo "Tip: run 'npm --prefix demo install && npm --prefix demo run verify' for pure-Node on-chain hash checks." >&2
  exit 1
fi

echo "1/4 Verifying committed source archive sha256..."
ACTUAL_SOURCE_SHA="$(sha256sum "$ARCHIVE" | awk '{print $1}')"
if [ "$ACTUAL_SOURCE_SHA" != "$EXPECTED_SOURCE_SHA256" ]; then
  echo "FAIL: archive sha256 $ACTUAL_SOURCE_SHA != expected $EXPECTED_SOURCE_SHA256" >&2
  exit 1
fi
echo "     OK: $ACTUAL_SOURCE_SHA"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "2/4 Extracting archive and building clean from source..."
tar -xzf "$ARCHIVE" -C "$TMP_DIR"
(cd "$TMP_DIR/source" && stellar contract build \
  --locked \
  --meta "source_sha256=${EXPECTED_SOURCE_SHA256}" \
  --meta "bldopt=--locked" >/dev/null)

BUILT_WASM="$TMP_DIR/source/target/wasm32v1-none/release/linkora_social.wasm"
BUILT_SHA="$(sha256sum "$BUILT_WASM" | awk '{print $1}')"
echo "     Built Wasm sha256: $BUILT_SHA"

echo "3/4 Fetching deployed Wasm from Stellar $NETWORK ($CONTRACT_ID)..."
stellar contract fetch \
  --contract-id "$CONTRACT_ID" \
  --network "$NETWORK" \
  -o "$TMP_DIR/onchain.wasm" >/dev/null

echo "4/4 Comparing local rebuild against on-chain Wasm byte-for-byte..."
ONCHAIN_SHA="$(sha256sum "$TMP_DIR/onchain.wasm" | awk '{print $1}')"
if [ "$BUILT_SHA" != "$EXPECTED_WASM_SHA256" ] || [ "$BUILT_SHA" != "$ONCHAIN_SHA" ]; then
  echo "FAIL: hash mismatch (built=$BUILT_SHA onchain=$ONCHAIN_SHA expected=$EXPECTED_WASM_SHA256)" >&2
  exit 1
fi
if ! cmp -s "$BUILT_WASM" "$TMP_DIR/onchain.wasm"; then
  echo "FAIL: Wasm files differ byte-for-byte despite matching hash (impossible unless corrupted)." >&2
  exit 1
fi

echo "SUCCESS: Rebuilt Wasm is byte-identical to on-chain Wasm (sha256 $ONCHAIN_SHA)."
