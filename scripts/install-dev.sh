#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
EXT_ID="qiudeng7.surface-markdown"
EXT_VERSION="$(node -p "require('${PROJECT_DIR}/package.json').version")"
VSIX_PATH="${PROJECT_DIR}/surface-markdown-${EXT_VERSION}.vsix"
EXT_ROOT="${HOME}/.vscode-server/extensions"
EXT_DIR="${EXT_ROOT}/${EXT_ID}-${EXT_VERSION}"

# Find latest vscode-server remote CLI
CODE_CLI="$(ls -dt "${HOME}"/.vscode-server/cli/servers/Stable-*/server/bin/remote-cli/code 2>/dev/null | head -n 1 || true)"

if [[ ! -f "${VSIX_PATH}" ]]; then
  echo "VSIX not found at ${VSIX_PATH}. Run 'npm run package' first." >&2
  exit 1
fi

if [[ -n "${CODE_CLI}" && -x "${CODE_CLI}" ]]; then
  echo "Installing VSIX via ${CODE_CLI}..."
  "${CODE_CLI}" --install-extension "${VSIX_PATH}" --force
else
  echo "Remote code CLI not found; extracting directly to ${EXT_DIR}" >&2
  mkdir -p "${EXT_DIR}"
  unzip -qo "${VSIX_PATH}" "extension/*" -d "${EXT_DIR}"
  mv "${EXT_DIR}/extension/"* "${EXT_DIR}/"
  rmdir "${EXT_DIR}/extension"
fi

if [[ -d "${EXT_DIR}" && ! -L "${EXT_DIR}" ]]; then
  echo "Replacing installed directory ${EXT_DIR} with symlink -> ${PROJECT_DIR}"
  rm -rf "${EXT_DIR}"
  ln -s "${PROJECT_DIR}" "${EXT_DIR}"
elif [[ -L "${EXT_DIR}" ]]; then
  echo "Symlink already exists: ${EXT_DIR} -> $(readlink "${EXT_DIR}")"
else
  echo "Warning: expected extension directory ${EXT_DIR} not found after install." >&2
  ls -la "${EXT_ROOT}" | grep surface-markdown || true
fi

echo "Done. Reload VSCode window once to activate host; afterwards rebuild web and click Reload Editor Webview."
