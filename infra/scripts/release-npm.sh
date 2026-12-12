#!/usr/bin/env bash
# Automated npm release helper for @alexsan-dev/san-wa-gateway
# Validates build/lint/typecheck/fitness/tests/tarball + CLI smoke test before publishing.
set -euo pipefail
IFS=$'\n\t'

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "${ROOT_DIR}"

BUMP_ARG=""
DIST_TAG="latest"
DRY_RUN=0
SKIP_TESTS=0
SKIP_GIT=0

log() { printf '[release-npm] %s\n' "$*"; }
die() { printf '[release-npm] ERROR: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
Usage: ./infra/scripts/release-npm.sh [OPTIONS]

Verify, bump version (optional), smoke-test packed tarball, and publish @alexsan-dev/san-wa-gateway to npm.

Options:
  --bump <patch|minor|major|X.Y.Z>  Bump version across workspace package.json, infra/vps/san-wa, and release-notes.ts
  --tag <dist-tag>                  npm dist-tag to publish under (default: latest)
  --dry-run                         Run all checks, pack tarball smoke tests, and npm publish --dry-run (no writes/publish)
  --skip-tests                      Skip pnpm -r test (build, lint, typecheck, fitness, and pack smoke tests still run)
  --skip-git                        Do not create a release commit/tag after live --bump publish
  -h, --help                        Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --bump) BUMP_ARG="${2:-}"; [[ -n "${BUMP_ARG}" ]] || die "--bump requires a value."; shift 2 ;;
    --tag) DIST_TAG="${2:-}"; [[ -n "${DIST_TAG}" ]] || die "--tag requires a value."; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    --skip-tests) SKIP_TESTS=1; shift ;;
    --skip-git) SKIP_GIT=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "Unknown option: $1" ;;
  esac
done

compute_next_version() {
  node -e '
    const fs = require("node:fs");
    const cur = JSON.parse(fs.readFileSync("package.json", "utf8")).version;
    const bump = process.argv[1];
    if (/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(bump)) {
      console.log(bump);
      process.exit(0);
    }
    const m = cur.match(/^(\d+)\.(\d+)\.(\d+)/);
    if (!m) {
      console.error("Cannot parse current version: " + cur);
      process.exit(1);
    }
    let major = Number(m[1]), minor = Number(m[2]), patch = Number(m[3]);
    if (bump === "patch") patch += 1;
    else if (bump === "minor") { minor += 1; patch = 0; }
    else if (bump === "major") { major += 1; minor = 0; patch = 0; }
    else {
      console.error("Invalid --bump target: " + bump);
      process.exit(1);
    }
    console.log(`${major}.${minor}.${patch}`);
  ' "$1"
}

apply_version_bump() {
  node -e '
    const fs = require("node:fs");
    const nextVer = process.argv[1];
    const pkgFiles = [
      "package.json",
      "packages/contracts/package.json",
      "apps/api/package.json",
      "apps/dashboard/package.json",
    ];
    for (const file of pkgFiles) {
      const json = JSON.parse(fs.readFileSync(file, "utf8"));
      json.version = nextVer;
      fs.writeFileSync(file, JSON.stringify(json, null, 2) + "\n", "utf8");
    }
    const cliPath = "infra/vps/san-wa";
    let cli = fs.readFileSync(cliPath, "utf8");
    if (!/^SAN_WA_VERSION="[^"]+"/m.test(cli)) {
      throw new Error("SAN_WA_VERSION not found in " + cliPath);
    }
    cli = cli.replace(/^SAN_WA_VERSION="[^"]+"/m, `SAN_WA_VERSION="${nextVer}"`);
    fs.writeFileSync(cliPath, cli, "utf8");

    const notesPath = "apps/api/src/application/system/release-notes.ts";
    let notes = fs.readFileSync(notesPath, "utf8");
    if (!/export const GATEWAY_VERSION = '\''[^'\'']+'\'';/.test(notes)) {
      throw new Error("GATEWAY_VERSION not found in " + notesPath);
    }
    notes = notes.replace(/export const GATEWAY_VERSION = '\''[^'\'']+'\'';/, `export const GATEWAY_VERSION = '\''${nextVer}'\'';`);
    fs.writeFileSync(notesPath, notes, "utf8");
  ' "$1"
}

PKG_NAME="$(node -e 'const fs=require("node:fs"); console.log(JSON.parse(fs.readFileSync("package.json","utf8")).name);')"
CURRENT_VERSION="$(node -e 'const fs=require("node:fs"); console.log(JSON.parse(fs.readFileSync("package.json","utf8")).version);')"

if [[ -n "${BUMP_ARG}" ]]; then
  NEXT_VERSION="$(compute_next_version "${BUMP_ARG}")"
  if [[ "${DRY_RUN}" -eq 1 ]]; then
    log "DRY RUN: planned version bump ${CURRENT_VERSION} -> ${NEXT_VERSION} (working tree left untouched)."
  else
    log "Bumping version ${CURRENT_VERSION} -> ${NEXT_VERSION} across workspace & CLI..."
    apply_version_bump "${NEXT_VERSION}"
    CURRENT_VERSION="${NEXT_VERSION}"
  fi
fi

log "Running build, lint, typecheck, and fitness gates..."
pnpm -r build
pnpm -r lint
pnpm -r typecheck
pnpm run fitness

if [[ "${SKIP_TESTS}" -eq 0 ]]; then
  log "Running full workspace test suite..."
  pnpm -r test
else
  log "Skipping pnpm -r test (--skip-tests)."
fi

log "Verifying npm package manifest and tarball contents..."
node infra/scripts/verify-npm-package.mjs --skip-fitness

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/san-wa-npm-release.XXXXXX")"
trap 'rm -rf "${TMP_DIR}"' EXIT

log "Packing npm tarball into temporary directory for CLI smoke tests..."
TARBALL_NAME="$(npm pack --silent --pack-destination "${TMP_DIR}" | tail -n 1)"
TARBALL_PATH="${TMP_DIR}/${TARBALL_NAME}"
[[ -f "${TARBALL_PATH}" ]] || die "Packed tarball not found: ${TARBALL_PATH}"

tar -xzf "${TARBALL_PATH}" -C "${TMP_DIR}"
CLI_BIN="${TMP_DIR}/package/bin/san-wa-gateway.mjs"
[[ -f "${CLI_BIN}" ]] || die "Unpacked CLI binary missing: ${CLI_BIN}"
cmp -s pnpm-lock.yaml "${TMP_DIR}/package/infra/docker/pnpm-lock.snapshot.yaml" \
  || die "Packed tarball lockfile snapshot does not match root pnpm-lock.yaml."

log "Running smoke tests against unpacked tarball..."
node "${CLI_BIN}" --version
node "${CLI_BIN}" --help >/dev/null
node "${CLI_BIN}" --dry-run \
  --domain wa.example.com \
  --vhost-user san-wa \
  --proxy-mode existing \
  --admin-email admin@example.com \
  --non-interactive >/dev/null
node "${CLI_BIN}" install --dry-run \
  --domain wa.example.com \
  --db-mode external \
  --database-url postgres://u:p@db.example.com:5432/san_wa \
  --redis-mode external \
  --redis-url redis://redis.example.com:6379/2 \
  --admin-email admin@example.com \
  --non-interactive >/dev/null
log "Tarball CLI smoke tests passed."

if [[ "${DRY_RUN}" -eq 1 ]]; then
  log "Running npm publish --dry-run --access public --tag ${DIST_TAG}..."
  npm publish --dry-run --access public --tag "${DIST_TAG}"
  log "DRY RUN completed successfully for ${PKG_NAME}@${CURRENT_VERSION}."
  exit 0
fi

npm whoami >/dev/null 2>&1 || die "Not authenticated to npm. Run 'npm login' first."

if npm view "${PKG_NAME}@${CURRENT_VERSION}" version >/dev/null 2>&1; then
  die "${PKG_NAME}@${CURRENT_VERSION} is already published on npm. Re-run with --bump patch|minor|major."
fi

log "Publishing ${PKG_NAME}@${CURRENT_VERSION} (tag: ${DIST_TAG})..."
npm publish --access public --tag "${DIST_TAG}"

if [[ -n "${BUMP_ARG}" && "${SKIP_GIT}" -eq 0 ]] && command -v git >/dev/null 2>&1 && [[ -d .git ]]; then
  changed_files="$(git status --porcelain | awk '{print $2}' | sort)"
  expected_files="$(printf '%s\n' \
    apps/api/package.json \
    apps/api/src/application/system/release-notes.ts \
    apps/dashboard/package.json \
    infra/vps/san-wa \
    package.json \
    packages/contracts/package.json | sort)"
  if [[ "${changed_files}" == "${expected_files}" ]]; then
    git add package.json packages/contracts/package.json apps/api/package.json apps/dashboard/package.json infra/vps/san-wa apps/api/src/application/system/release-notes.ts
    git commit -m "chore(release): v${CURRENT_VERSION}"
    git tag -a "v${CURRENT_VERSION}" -m "Release v${CURRENT_VERSION}"
    log "Created commit and annotated tag v${CURRENT_VERSION}. Push with: git push origin main --follow-tags"
  else
    log "Working tree contains other modified files; commit and tag manually:"
    log "  git add -A && git commit -m \"chore(release): v${CURRENT_VERSION}\" && git tag -a \"v${CURRENT_VERSION}\" -m \"Release v${CURRENT_VERSION}\" && git push origin main --follow-tags"
  fi
fi

log "Published ${PKG_NAME}@${CURRENT_VERSION} cleanly!"
log "Verify with: sudo npx ${PKG_NAME}@${CURRENT_VERSION} --version"
