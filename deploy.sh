#!/bin/zsh
# 在目标 Mac 上以持有签名证书的普通用户运行。
set -eu
umask 077
cd "${0:A:h}"
if [[ "$OSTYPE" != darwin* || "$EUID" == 0 ]]; then
  print -u2 "请在 macOS 上以普通用户执行，脚本会按需请求 sudo。"
  exit 1
fi
action=${1:-install}
case "$action" in
  switch-agent|switch-daemon) exec /bin/zsh scripts/switch-mode.sh "${action#switch-}" ;;
  install|update|rollback|start|stop|restart|status|check|password) ;;
  *) print -u2 '用法：./deploy.sh [install [--agent]|update|rollback|start|stop|restart|status|check|password|switch-agent|switch-daemon]'; exit 1 ;;
esac
if (( $# > 1 )) && [[ "$action" != install || "$2" != --agent || $# != 2 ]]; then
  print -u2 "只有首次 install 支持 --agent"
  exit 1
fi
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
has_node() {
  command -v node >/dev/null && command -v npm >/dev/null && node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>24||a===24&&b>=2?0:1)'
}
if ! has_node; then
  if command -v brew >/dev/null; then
    export PATH="$(brew --prefix)/opt/node@24/bin:$PATH"
    if ! has_node && [[ "$action" == install ]]; then
      brew install node@24
      rehash
    fi
  fi
  has_node || { print -u2 "请安装 Node.js 24.2+ 和 npm，再重新执行。"; exit 1; }
fi
base="$HOME/Library/Application Support/SparkleHub"
if [[ "$action" == check ]]; then
  exec node scripts/deploy.mjs check
fi
mkdir -p "$base"
zmodload zsh/system
: >> "$base/deploy.lock"
zsystem flock -t 0 -f lockfd "$base/deploy.lock" || { print -u2 "另一个部署操作正在执行"; exit 1; }
if [[ "$action" == update ]]; then
  [[ -f "$base/config.json" ]] || { print -u2 "请先运行 ./deploy.sh"; exit 1; }
  [[ "$(git branch --show-current)" == main && -z "$(git status --porcelain)" ]] || { print -u2 "请在干净的 main 分支执行更新，脚本不会覆盖本地修改。"; exit 1; }
  git fetch origin main
  git merge-base --is-ancestor HEAD FETCH_HEAD || { print -u2 "本地分支有独立提交，请先人工核对。"; exit 1; }
  git merge --ff-only FETCH_HEAD
  # 更新后使用新版本部署逻辑，保留原有启动模式和配置。
  action=install
fi
if [[ "$action" == password || ( "$action" == install && ! -f "$base/config.json" ) ]]; then
  if [[ "$action" == install && -z "${HUB_PUBLIC_URL:-}" ]]; then
    read -r 'HUB_PUBLIC_URL?请输入服务根地址（内网如 http://192.168.1.154:5174，公网请用 HTTPS）：'
    export HUB_PUBLIC_URL
  fi
  if [[ -z "${HUB_ADMIN_PASSWORD:-}" ]]; then
    read -rs 'HUB_ADMIN_PASSWORD?设置 admin 密码（至少 6 个字符）：'
    print
    read -rs 'confirmation?请再输入一次：'
    print
    [[ "$HUB_ADMIN_PASSWORD" == "$confirmation" ]] || { print -u2 "两次密码不一致"; exit 1; }
    export HUB_ADMIN_PASSWORD
  fi
fi
node scripts/deploy.mjs "$action" "${2:-}"
