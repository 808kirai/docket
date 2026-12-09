# Commands from CLAUDE.md: make test | make seed | make eval SUITE=<name> SPLIT=dev | make e2e
# Recipes use only `cd <dir> && <command>`, so they run the same from Git Bash,
# PowerShell or cmd on Windows, and on Linux CI.

ifeq ($(OS),Windows_NT)
  PYTHON ?= py -3.12
  VENV_PY := .venv/Scripts/python.exe
else
  PYTHON ?= python3
  VENV_PY := .venv/bin/python
endif

.PHONY: setup test test-web test-docsvc test-db test-secrets dev-web dev-docsvc seed migrate timers eval eval-report e2e

## One-time setup: git hook, web and db packages, Python virtual env for docsvc.
setup:
	git config core.hooksPath .githooks
	cd web && npm ci
	cd db && npm ci
	cd docsvc && $(PYTHON) -m venv .venv
	cd docsvc && "$(VENV_PY)" -m pip install -r requirements-dev.txt

## Everything CI runs. Run this before saying a task is done.
test: test-web test-docsvc test-db test-secrets

test-web:
	cd web && npm run lint
	cd web && npm run typecheck
	cd web && npm test

test-docsvc:
	cd docsvc && "$(VENV_PY)" -m ruff check .
	cd docsvc && "$(VENV_PY)" -m pytest -q

## Needs no database server: the tests start their own Postgres inside Node.
test-db:
	cd db && npm run typecheck
	cd db && npm test

test-secrets:
	$(PYTHON) scripts/check_secret_scan.py

## Run the apps locally. Ctrl+C to stop.
dev-web:
	cd web && npm run dev

dev-docsvc:
	cd docsvc && "$(VENV_PY)" -m uvicorn main:app --reload

## Wipes the hosted demo database and rebuilds it. make seed DEMO_DATE=2026-12-14 picks the demo day.
seed:
	cd db && npm run seed -- $(DEMO_DATE)

## Applies new migrations to the hosted demo database and keeps its data.
migrate:
	cd db && npm run migrate

## Runs the timer job once against the hosted project, as the hourly scheduler does. Prints counts only.
timers:
	cd db && npm run timers

eval:
	python eval/run.py --suite $(SUITE) --split $(or $(SPLIT),dev)

eval-report:
	python eval/report.py

# One-time setup: cd e2e && npm ci, then either npx playwright install chromium, or set E2E_CHROME_PATH to a Chrome.
# The web app starts itself (npm --prefix ../web run dev) unless E2E_BASE_URL is set to a running app.
e2e:
	cd e2e && npx playwright test
