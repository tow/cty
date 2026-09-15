#!/bin/sh
# Installs the Python oracles the test suite shells out to — lxml for the
# IRmark/Schematron checks and Arelle's UK plug-in for the mandatory iXBRL
# qualification — into the repo's own .venv. Tests and scripts find that venv
# automatically (src/testing/oracles.ts), so this runs once per checkout.
# Versions are pinned to what CI validates against; change both together.
set -eu
cd "$(dirname "$0")/.."
[ -x .venv/bin/python ] || python3 -m venv .venv
.venv/bin/pip install --quiet --upgrade pip
.venv/bin/pip install --quiet lxml arelle-release==2.37.75 tinycss2==1.4.0 elementpath==5.0.4
.venv/bin/python -c "import lxml, arelle" && echo "oracles ready in .venv"
