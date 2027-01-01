#!/bin/sh
# Copie le front du prototype dans public/ et branche le shim serveur.
set -e
cd "$(dirname "$0")/.."
cp app/historique.json app/agenda.json public/
sed 's#<script>\n{#&#' app/index.html | awk '/^<script>$/ && !done {print "<script src=\"shim.js\"></script>"; done=1} {print}' > public/index.html
echo "public/ prêt"
