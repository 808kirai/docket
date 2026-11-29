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

.PHONY: setup test test-web test-docsvc test-secrets dev-web dev-docsvc seed eval e2e

## One-time setup: git hook, web packages, Python virtual env for docsvc.
setup:
	git config core.hooksPath .githooks
	cd web && npm ci
	cd docsvc && $(PYTHON) -m venv .venv
	cd docsvc && "$(VENV_PY)" -m pip install -r requirements-dev.txt

## Everything CI runs. Run this before saying a task is done.
test: test-web test-docsvc test-secrets

test-web:
	cd web && npm run lint
	cd web && npm run typecheck
	cd web && npm test

test-docsvc:
	cd docsvc && "$(VENV_PY)" -m ruff check .
	cd docsvc && "$(VENV_PY)" -m pytest -q

test-secrets:
	$(PYTHON) scripts/check_secret_scan.py

## Run the apps locally. Ctrl+C to stop.
dev-web:
	cd web && npm run dev

dev-docsvc:
	cd docsvc && "$(VENV_PY)" -m uvicorn main:app --reload

seed:
	@echo make seed is not built yet: WP2 adds the seed script, see issue 2 && exit 1

eval:
	@echo make eval is not built yet: the eval harness is issue 21 && exit 1

e2e:
	@echo make e2e is not built yet: WP19 adds the Playwright tests, see issue 19 && exit 1
