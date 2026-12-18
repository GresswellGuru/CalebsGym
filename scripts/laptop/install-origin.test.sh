#!/usr/bin/env bash
# Exercise the installer with synthetic instance directories and no Docker daemon.
set -euo pipefail
cd "$(dirname "$0")/../.."
test_dir=$(mktemp -d)
trap 'rm -rf -- "$test_dir"' EXIT
mkdir "$test_dir/bin"
cat > "$test_dir/bin/docker" <<'MOCK'
#!/usr/bin/env bash
case "$*" in
  'compose version --short') echo '2.24.4' ;;
  *' up '*) [[ ${TEST_START_FAIL:-0} == 0 ]] ;;
esac
MOCK
printf '#!/bin/sh\nexit 0\n' > "$test_dir/bin/curl"
chmod +x "$test_dir/bin/"*
export PATH="$test_dir/bin:$PATH" CALEBS_PORT=18741
unset CALEBS_KEY
tool=./scripts/laptop/gym

export CALEBS_HOME="$test_dir/main" CALEBS_ORIGIN=https://gym.example.com:8444
if TEST_START_FAIL=1 "$tool" install; then exit 1; fi
grep -qx 'ORIGIN=https://gym.example.com:8444' "$CALEBS_HOME/app.env"
grep -qx 'RP_ID=gym.example.com' "$CALEBS_HOME/app.env"
grep -qx '18741' "$CALEBS_HOME/port"
test ! -e "$CALEBS_HOME/release"
printf 'synthetic saved data\n' > "$CALEBS_HOME/data/marker"
cp "$CALEBS_HOME/app.env" "$CALEBS_HOME/backup.key" "$test_dir/"
"$tool" install
cmp "$test_dir/app.env" "$CALEBS_HOME/app.env"
cmp "$test_dir/backup.key" "$CALEBS_HOME/backup.key"
grep -qx 'synthetic saved data' "$CALEBS_HOME/data/marker"

for origin in http://gym.example.com https://gym.example.com: https://gym.example.com:0 \
  https://gym.example.com:65536 https://gym.example.com:abc https://gym.example.com:8444/ \
  https://gym.example.com:8444/path 'https://gym.example.com:8444?q=x' \
  'https://gym.example.com:8444#x' https://user@gym.example.com:8444 \
  https://-gym.example.com:8444 https://127.0.0.1:8444; do
  if CALEBS_HOME="$test_dir/rejected" CALEBS_ORIGIN="$origin" "$tool" install 2>"$test_dir/error"; then exit 1; fi
  grep -q 'HTTPS DNS origin with an optional port' "$test_dir/error"
  test ! -e "$test_dir/rejected/app.env"
  test ! -e "$test_dir/rejected/data"
done
CALEBS_HOME="$test_dir/rejected" "$tool" install
grep -qx 'ORIGIN=https://gym.example.com:8444' "$test_dir/rejected/app.env"

CALEBS_HOME="$test_dir/default-https" CALEBS_ORIGIN=https://gym.example.com:443 "$tool" install
grep -qx 'ORIGIN=https://gym.example.com' "$test_dir/default-https/app.env"
CALEBS_HOME="$test_dir/https" CALEBS_ORIGIN=https://gym.example.com "$tool" install
grep -qx 'ORIGIN=https://gym.example.com' "$test_dir/https/app.env"
CALEBS_HOME="$test_dir/max-port" CALEBS_ORIGIN=https://GYM.example.com:65535 "$tool" install
grep -qx 'ORIGIN=https://gym.example.com:65535' "$test_dir/max-port/app.env"
CALEBS_HOME="$test_dir/local" CALEBS_ORIGIN= "$tool" install
grep -qx 'ORIGIN=http://localhost:18741' "$test_dir/local/app.env"
grep -qx 'RP_ID=localhost' "$test_dir/local/app.env"
