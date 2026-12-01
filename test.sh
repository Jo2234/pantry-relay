#!/bin/sh
set -eu
cd "$(dirname "$0")"
node --test tests/planner.test.mjs
PYTHONDONTWRITEBYTECODE=1 "${PYTHON:-python3}" tests/browser.py
