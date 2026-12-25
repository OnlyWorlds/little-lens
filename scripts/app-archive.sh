#!/usr/bin/env bash
# The built page as one archive for an app to carry: what dist/ holds, without the web host's own two
# files. The same dist/ always makes the same bytes (names in order, no clock, no owner).
#   bash scripts/app-archive.sh [folder to write to]
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-.}"
name=little-lens-app.tar.gz
test -f dist/index.html
# Handed on with the code they are for: the packages' licences, which the build writes, and the icons'.
grep -q 'd3-force' dist/licenses.txt
grep -q 'Apache License' dist/licenses-icons.txt
(cd dist && LC_ALL=C ls -A | grep -vxE '_headers|_redirects') |
  tar -C dist --sort=name --mtime='UTC 2000-01-01' --owner=0 --group=0 --numeric-owner --mode='u=rwX,go=rX' --format=ustar -cf - -T - |
  gzip -9n > "$out/$name"
(cd "$out" && sha256sum --text "$name" > "$name.sha256" && cat "$name.sha256")
