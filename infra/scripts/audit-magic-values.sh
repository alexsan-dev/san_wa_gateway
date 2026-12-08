#!/usr/bin/env bash
# ==============================================================================
# SCRIPT : audit-magic-values.sh
# DESCRIPTION : Static design-token scanner checking for hardcoded magic values
#               (arbitrary hex colors, out-of-scale px spacings, inline colors,
#               raw CSS colors without var(), generic violet/indigo palettes,
#               and excessive z-index values).
# EXIT CODE : 0 if compliant, 1 if violations are detected.
# ==============================================================================

set -euo pipefail

ANSI_RESET="\033[0m"
ANSI_BOLD="\033[1m"
ANSI_RED="\033[31m"
ANSI_GREEN="\033[32m"
ANSI_YELLOW="\033[33m"
ANSI_BLUE="\033[34m"
ANSI_CYAN="\033[36m"
ANSI_GRAY="\033[90m"

function print_help() {
  echo -e "${ANSI_BOLD}${ANSI_BLUE}=== Design Token Audit Scanner (audit-magic-values.sh) ===${ANSI_RESET}"
  echo ""
  echo -e "${ANSI_BOLD}USAGE :${ANSI_RESET}"
  echo "  bash infra/scripts/audit-magic-values.sh [OPTIONS] [TARGET_DIR]"
  echo ""
  echo -e "${ANSI_BOLD}OPTIONS :${ANSI_RESET}"
  echo "  -t, --target <dir>   Directory to scan (Default: src/, app/, or .)"
  echo "  -h, --help           Show this help message and exit"
  echo ""
  echo -e "${ANSI_BOLD}EXAMPLES :${ANSI_RESET}"
  echo "  bash infra/scripts/audit-magic-values.sh apps/dashboard/src"
  echo "  bash infra/scripts/audit-magic-values.sh --target apps/dashboard/src"
  echo ""
}

TARGET_DIR=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help)
      print_help
      exit 0
      ;;
    -t|--target)
      TARGET_DIR="${2:-}"
      shift 2
      ;;
    --target=*)
      TARGET_DIR="${1#*=}"
      shift 1
      ;;
    -*)
      echo -e "${ANSI_RED}Unknown option: $1${ANSI_RESET}" >&2
      print_help
      exit 1
      ;;
    *)
      if [[ -z "${TARGET_DIR}" ]]; then
        TARGET_DIR="$1"
      fi
      shift 1
      ;;
  esac
done

if [[ -z "${TARGET_DIR}" ]]; then
  if [[ -d "src" ]]; then
    TARGET_DIR="src"
  elif [[ -d "app" ]]; then
    TARGET_DIR="app"
  else
    TARGET_DIR="."
  fi
fi

if [[ ! -d "${TARGET_DIR}" ]]; then
  echo -e "${ANSI_RED}[audit-magic-values] Directory not found: ${TARGET_DIR}${ANSI_RESET}" >&2
  exit 1
fi

echo -e "${ANSI_BOLD}${ANSI_BLUE}[audit-magic-values] Scanning design tokens in: ${ANSI_CYAN}${TARGET_DIR}${ANSI_RESET}\n"

TOTAL_VIOLATIONS=0

EXCLUDE_DIRS=(
  --exclude-dir="node_modules"
  --exclude-dir=".git"
  --exclude-dir="dist"
  --exclude-dir="build"
  --exclude-dir=".next"
  --exclude-dir=".nuxt"
  --exclude-dir=".expo"
  --exclude-dir="coverage"
  --exclude-dir="tokens"
  --exclude-dir="tests"
  --exclude-dir="test"
  --exclude-dir="__tests__"
  --exclude-dir="fixtures"
  --exclude-dir="mockups"
  --exclude-dir="templates"
)

EXCLUDE_FILES=(
  --exclude="audit-magic-values.sh"
  --exclude="tokens.*"
  --exclude="tailwind.tokens.*"
  --exclude="tailwind.config.*"
  --exclude="*.svg"
  --exclude="*.json"
  --exclude="*.lock"
  --exclude="pnpm-lock.yaml"
  --exclude="package-lock.json"
  --exclude="*.test.*"
  --exclude="*.spec.*"
)

INCLUDE_EXTENSIONS=(
  --include="*.js"
  --include="*.jsx"
  --include="*.ts"
  --include="*.tsx"
  --include="*.vue"
  --include="*.svelte"
  --include="*.html"
  --include="*.css"
  --include="*.scss"
)

# 1. Arbitrary Tailwind hex colors (e.g., bg-[#...], text-[#...])
ARBITRARY_TW_COLORS=$(grep -rnE \
  "${EXCLUDE_DIRS[@]}" "${EXCLUDE_FILES[@]}" "${INCLUDE_EXTENSIONS[@]}" \
  '(bg|text|border|ring|stroke|fill)-\[#[0-9a-fA-F]{3,8}\]' \
  "${TARGET_DIR}" 2>/dev/null || true)

if [[ -n "${ARBITRARY_TW_COLORS}" ]]; then
  COUNT=$(echo "${ARBITRARY_TW_COLORS}" | wc -l)
  TOTAL_VIOLATIONS=$((TOTAL_VIOLATIONS + COUNT))
  echo -e "${ANSI_RED}${ANSI_BOLD}[VIOLATION] ${COUNT} arbitrary Tailwind hex color class(es):${ANSI_RESET}"
  echo -e "${ANSI_YELLOW}Rule: Use semantic CSS/Tailwind tokens defined in apps/dashboard/src/styles/tokens/tokens.css${ANSI_RESET}"
  echo "${ARBITRARY_TW_COLORS}" | while read -r line; do
    echo -e "  -> ${line}"
  done
  echo ""
fi

# 2. Arbitrary px spacings outside the 4px scale (44px touch targets are explicitly allowed)
RAW_SPACING=$(grep -rnE \
  "${EXCLUDE_DIRS[@]}" "${EXCLUDE_FILES[@]}" "${INCLUDE_EXTENSIONS[@]}" \
  '(p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|w|h|min-w|min-h)-\[[0-9]+px\]' \
  "${TARGET_DIR}" 2>/dev/null || true)

ARBITRARY_TW_SPACING=""
if [[ -n "${RAW_SPACING}" ]]; then
  ARBITRARY_TW_SPACING=$(echo "${RAW_SPACING}" | grep -vE '(min-h|min-w|h|w)-\[44px\]' || true)
fi

if [[ -n "${ARBITRARY_TW_SPACING}" ]]; then
  COUNT=$(echo "${ARBITRARY_TW_SPACING}" | wc -l)
  TOTAL_VIOLATIONS=$((TOTAL_VIOLATIONS + COUNT))
  echo -e "${ANSI_RED}${ANSI_BOLD}[VIOLATION] ${COUNT} arbitrary px spacing(s):${ANSI_RESET}"
  echo -e "${ANSI_YELLOW}Rule: Use the standard Tailwind scale (44px accessibility touch targets are exempt).${ANSI_RESET}"
  echo "${ARBITRARY_TW_SPACING}" | while read -r line; do
    echo -e "  -> ${line}"
  done
  echo ""
fi

# 3. Raw inline hex or rgb/hsl colors in JSX/HTML styles
INLINE_RAW_COLORS=$(grep -rnE \
  "${EXCLUDE_DIRS[@]}" "${EXCLUDE_FILES[@]}" "${INCLUDE_EXTENSIONS[@]}" \
  '(style=.*(#[0-9a-fA-F]{3,8}|(rgb|hsl)a?\([0-9 ,.%]+\)))' \
  "${TARGET_DIR}" 2>/dev/null || true)

if [[ -n "${INLINE_RAW_COLORS}" ]]; then
  COUNT=$(echo "${INLINE_RAW_COLORS}" | wc -l)
  TOTAL_VIOLATIONS=$((TOTAL_VIOLATIONS + COUNT))
  echo -e "${ANSI_RED}${ANSI_BOLD}[VIOLATION] ${COUNT} raw color(s) in inline style:${ANSI_RESET}"
  echo -e "${ANSI_YELLOW}Rule: Bind inline styles to CSS custom properties from tokens.css.${ANSI_RESET}"
  echo "${INLINE_RAW_COLORS}" | while read -r line; do
    echo -e "  -> ${line}"
  done
  echo ""
fi

# 4. Raw CSS color declarations without var(--*)
RAW_CSS_COLORS=$(grep -rnE \
  "${EXCLUDE_DIRS[@]}" "${EXCLUDE_FILES[@]}" --include="*.css" --include="*.scss" \
  '(color|background|background-color|border-color)\s*:\s*(#[0-9a-fA-F]{3,8}|(rgb|hsl)a?\([0-9 ,.%]+\))\s*;' \
  "${TARGET_DIR}" 2>/dev/null || true)

if [[ -n "${RAW_CSS_COLORS}" ]]; then
  COUNT=$(echo "${RAW_CSS_COLORS}" | wc -l)
  TOTAL_VIOLATIONS=$((TOTAL_VIOLATIONS + COUNT))
  echo -e "${ANSI_RED}${ANSI_BOLD}[VIOLATION] ${COUNT} hardcoded CSS color declaration(s) without var():${ANSI_RESET}"
  echo -e "${ANSI_YELLOW}Rule: Reference var(--san-*) variables from apps/dashboard/src/styles/tokens/tokens.css${ANSI_RESET}"
  echo "${RAW_CSS_COLORS}" | while read -r line; do
    echo -e "  -> ${line}"
  done
  echo ""
fi

# 5. Generic stereotype purple/indigo Tailwind palettes outside design tokens
GENERIC_TW_COLORS=$(grep -rnE \
  "${EXCLUDE_DIRS[@]}" "${EXCLUDE_FILES[@]}" "${INCLUDE_EXTENSIONS[@]}" \
  '\b(bg|text|border|ring|stroke|fill|from|via|to)-(purple|indigo|fuchsia|violet)-[0-9]{2,3}\b' \
  "${TARGET_DIR}" 2>/dev/null || true)

if [[ -n "${GENERIC_TW_COLORS}" ]]; then
  COUNT=$(echo "${GENERIC_TW_COLORS}" | wc -l)
  TOTAL_VIOLATIONS=$((TOTAL_VIOLATIONS + COUNT))
  echo -e "${ANSI_RED}${ANSI_BOLD}[VIOLATION] ${COUNT} generic violet/indigo Tailwind class(es):${ANSI_RESET}"
  echo -e "${ANSI_YELLOW}Rule: Use the project design tokens (e.g., bg-primary, text-on-surface).${ANSI_RESET}"
  echo "${GENERIC_TW_COLORS}" | while read -r line; do
    echo -e "  -> ${line}"
  done
  echo ""
fi

# 6. Excessive arbitrary z-index values (z-[999*])
ARBITRARY_Z_INDEX=$(grep -rnE \
  "${EXCLUDE_DIRS[@]}" "${EXCLUDE_FILES[@]}" "${INCLUDE_EXTENSIONS[@]}" \
  '\bz-\[999[0-9]*\]' \
  "${TARGET_DIR}" 2>/dev/null || true)

if [[ -n "${ARBITRARY_Z_INDEX}" ]]; then
  COUNT=$(echo "${ARBITRARY_Z_INDEX}" | wc -l)
  TOTAL_VIOLATIONS=$((TOTAL_VIOLATIONS + COUNT))
  echo -e "${ANSI_RED}${ANSI_BOLD}[VIOLATION] ${COUNT} excessive z-index value(s) (z-[999*]):${ANSI_RESET}"
  echo -e "${ANSI_YELLOW}Rule: Use ordered z-index scale tokens (z-10, z-20, z-50).${ANSI_RESET}"
  echo "${ARBITRARY_Z_INDEX}" | while read -r line; do
    echo -e "  -> ${line}"
  done
  echo ""
fi

if [[ ${TOTAL_VIOLATIONS} -gt 0 ]]; then
  echo -e "${ANSI_BOLD}${ANSI_RED}[AUDIT FAILED] ${TOTAL_VIOLATIONS} magic value violation(s) detected.${ANSI_RESET}"
  echo -e "${ANSI_YELLOW}Refactor hardcoded values to semantic tokens in apps/dashboard/src/styles/tokens/tokens.css.${ANSI_RESET}"
  exit 1
else
  echo -e "${ANSI_BOLD}${ANSI_GREEN}[AUDIT PASSED] Zero magic values detected in ${TARGET_DIR}.${ANSI_RESET}"
  exit 0
fi
