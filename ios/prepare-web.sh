#!/bin/sh
# Copies the web game (../docs) into ios/web for the app bundle, with Three.js bundled
# locally so the app works offline. Run from the repo root or from ios/.
set -eu
cd "$(dirname "$0")"
rm -rf web
cp -R ../docs web
rm -f web/sw.js web/.nojekyll
curl -fsSL https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js -o web/three.min.js
sed -i.bak 's#https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js#three.min.js#' web/index.html
rm -f web/index.html.bak
grep -q 'src="three.min.js"' web/index.html
echo "web folder ready: $(ls web | tr '\n' ' ')"
