#!/bin/sh
# Check the installed files in a minimal Ubuntu container independent of the build host.
set -eu
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -qq --no-install-recommends -y /installers/*.deb
cd /opt/Snail
test "$(readlink -f /usr/bin/snail)" = "$PWD/snail"
test "$(stat -c %u chrome-sandbox)" = 0
for binary in ./snail ./resources/native/snail_native.node; do
  libraries=$(runuser -u ubuntu -- ldd "$binary")
  if printf '%s\n' "$libraries" | grep 'not found'; then
    echo "Missing dependencies for $binary" >&2
    exit 1
  fi
done
