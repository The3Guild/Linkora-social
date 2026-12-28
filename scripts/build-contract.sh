#!/usr/bin/env bash
# Deterministic build of the Linkora Social Soroban contract (v2).
#
# Produces contracts/linkora-social/target/wasm32v1-none/release/linkora_social.wasm
# with sha256 fe76f71bd20a254649bfe20117bc951ded69d8ff435e8f6158117ec5ddf4299e —
# identical to the Wasm deployed at CBLY4CTFEXNRDZQRJ67WMCXEP36SVD73T6L6FGWYBXQ5HWX5POSPDTWU.
#
# Requirements:
#   - Stellar CLI >= 30.0 (built with 30.0.1; `cargo install stellar-cli --locked --version 30.0.1`)
#   - Rust toolchain with wasm32v1-none target (built with rustc 1.98.1)
#   - soroban-sdk 22.0.11 (pinned in Cargo.lock — hence --locked)
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CRATE_DIR="$ROOT_DIR/contracts/linkora-social"
ARCHIVE="$ROOT_DIR/contracts/artifacts/linkora-social-source.tar.gz"

EXPECTED_WASM_SHA256="fe76f71bd20a254649bfe20117bc951ded69d8ff435e8f6158117ec5ddf4299e"
EXPECTED_SOURCE_SHA256="84fd900e768f6ee2e49c10d4756e3df82d8dca562f922dffa619ab34b4540362"

if ! command -v stellar >/dev/null 2>&1; then
  echo "Error: 'stellar' CLI not found on PATH." >&2
  echo "Install Stellar CLI 30.0.1: https://developers.stellar.org/docs/tools/developer-tools/cli/installation" >&2
  exit 1
fi

# Embed the sha256 of the immutable published source archive (never regenerate/overwrite
# contracts/artifacts/linkora-social-source.tar.gz with different bytes — its hash is on-chain).
SOURCE_SHA="$EXPECTED_SOURCE_SHA256"
if [ -f "$ARCHIVE" ]; then
  COMPUTED="$(sha256sum "$ARCHIVE" | awk '{print $1}')"
  if [ "$COMPUTED" != "$EXPECTED_SOURCE_SHA256" ]; then
    echo "Error: $ARCHIVE sha256 is $COMPUTED, expected $EXPECTED_SOURCE_SHA256." >&2
    echo "Refusing to build against a modified source archive. Restore the committed archive." >&2
    exit 1
  fi
fi

echo "Building Linkora Social contract (locked dependencies + SEP-58 metadata)..."
(cd "$CRATE_DIR" && stellar contract build \
  --locked \
  --meta "source_sha256=${SOURCE_SHA}" \
  --meta "bldopt=--locked")

WASM_PATH="$CRATE_DIR/target/wasm32v1-none/release/linkora_social.wasm"
WASM_SHA="$(sha256sum "$WASM_PATH" | awk '{print $1}')"

echo "Built Wasm:  $WASM_PATH"
echo "sha256:      $WASM_SHA"

if [ "$WASM_SHA" != "$EXPECTED_WASM_SHA256" ]; then
  echo "WARNING: Wasm sha256 differs from the published release ($EXPECTED_WASM_SHA256)." >&2
  echo "Check your Rust/Stellar CLI versions (expected: rustc 1.98.1, Stellar CLI 30.0.1) and Cargo.lock." >&2
  exit 1
fi

echo "OK: Wasm sha256 matches the exact code deployed on Stellar testnet."
