#!/usr/bin/env bash
# Run after building the images. All records and credentials are synthetic.
set -euo pipefail
cd "$(dirname "$0")/../.."
tool=./scripts/laptop/gym
test_dir=$(mktemp -d)
export CALEBS_HOME="$test_dir/main" CALEBS_PORT=18741
trap 'for name in main restored; do CALEBS_HOME="$test_dir/$name" "$tool" stop >/dev/null 2>&1 || true; done' EXIT
"$tool" install
url=http://localhost:$CALEBS_PORT
if "$tool" seal; then exit 1; fi
request() {
  curl --noproxy "*" -fsS -H "Origin: $url" -H "Sec-Fetch-Site: same-origin" -H 'Content-Type: application/json' "$@"
}
credential='{"name":"Synthetic Tester","password":"synthetic-test-passphrase-0123"}'
request -c "$test_dir/session" -d "$credential" "$url/api/register/password" >/dev/null
python3 - <<'PYFIXTURE' > "$test_dir/profile.json"
import json
with open("docs/fitness-coach/android-acceptance-backup.json") as source:
    state = json.load(source)
state["unit"] = "lb"
state["workouts"] = [{
    "id": "synthetic-deployment-workout", "d": "2026-11-01", "start": 1793530800000,
    "end": 1793531400000, "name": "Synthetic deployment workout",
    "entries": [{"id": "test-knee", "sets": [{"r": 6, "w": 0, "done": True}]}]
}]
json.dump({"baseRev": 0, "state": state}, __import__("sys").stdout)
PYFIXTURE
request -b "$test_dir/session" -X PUT --data-binary @"$test_dir/profile.json" "$url/api/data" >/dev/null
request -b "$test_dir/session" "$url/api/data" > "$test_dir/original.json"
python3 - "$test_dir/original.json" <<'PYASSERT'
import json, sys
with open(sys.argv[1]) as source:
    state = json.load(source)["state"]
assert state["unit"] == "lb"
assert len(state["customEx"]) == 6 and len(state["fitnessCoachEvents"]) == 2
assert [workout["id"] for workout in state["workouts"]] == ["synthetic-deployment-workout"]
PYASSERT
"$tool" seal
"$tool" install
test "$(curl --noproxy "*" -s -o /dev/null -w '%{http_code}' -H "Origin: $url" -H 'Content-Type: application/json' -d '{"name":"Other","password":"another-synthetic-password-123"}' "$url/api/register/password")" = 403
"$tool" restart
request -b "$test_dir/session" "$url/api/data" | python3 -c 'import json,sys; assert json.load(sys.stdin)["state"]["unit"] == "lb"'
python3 - "$test_dir/marker.png" <<'PYPNG'
import base64, sys
with open(sys.argv[1], "wb") as output:
    output.write(base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+f4ZsAAAAASUVORK5CYII="))
PYPNG
media=$(sha256sum "$test_dir/marker.png")
media_url="$url/api/media/${media%% *}"
curl --noproxy '*' -fsS -H "Origin: $url" -H 'Content-Type: image/png' \
  -b "$test_dir/session" -X PUT --data-binary @"$test_dir/marker.png" "$media_url" >/dev/null
archive=$("$tool" backup | tail -1)
test -z "$("$tool" backup-due)"
if [[ ${CALEBS_TEST_NEXT_TOOL:-} ]]; then
  update=$("$CALEBS_TEST_NEXT_TOOL" update)
  pin=${update##Pre-update backup: }
  "$CALEBS_TEST_NEXT_TOOL" verify "$pin"
  request -b "$test_dir/session" "$url/api/data" | python3 -c '
import json,sys
profile=json.load(sys.stdin)
profile["state"]["unit"]="kg"
json.dump({"baseRev": profile["rev"], "state": profile["state"]}, sys.stdout)
' > "$test_dir/changed.json"
  request -b "$test_dir/session" -X PUT --data-binary @"$test_dir/changed.json" "$url/api/data" >/dev/null
  if "$CALEBS_TEST_NEXT_TOOL" rollback "$test_dir/missing.tar.gz.gpg"; then exit 1; fi
  request -b "$test_dir/session" "$url/api/data" | python3 -c 'import json,sys; assert json.load(sys.stdin)["state"]["unit"] == "kg"'
  "$CALEBS_TEST_NEXT_TOOL" rollback "$pin"
  request -b "$test_dir/session" "$url/api/data" > "$test_dir/rolled-back.json"
  cmp "$test_dir/original.json" "$test_dir/rolled-back.json"
fi
"$tool" verify "$archive"
cp "$archive" "$test_dir/damaged.tar.gz.gpg"
truncate -s 60 "$test_dir/damaged.tar.gz.gpg"
if "$tool" verify "$test_dir/damaged.tar.gz.gpg"; then exit 1; fi
"$tool" stop
export CALEBS_KEY="$CALEBS_HOME/backup.key" CALEBS_HOME="$test_dir/restored"
"$tool" restore "$archive"
request -c "$test_dir/restored-session" -d "$credential" "$url/api/login/password" >/dev/null
request -b "$test_dir/restored-session" "$url/api/data" > "$test_dir/after.json"
python3 - "$test_dir/original.json" "$test_dir/after.json" <<'PYCOMPARE'
import json, sys
with open(sys.argv[1]) as original, open(sys.argv[2]) as restored:
    assert json.load(original) == json.load(restored)
PYCOMPARE
curl --noproxy '*' -fsS -b "$test_dir/restored-session" "$media_url" > "$test_dir/after.png"
cmp "$test_dir/marker.png" "$test_dir/after.png"
echo "Fresh installation, repeat, restart, encrypted verification and clean restoration passed."
