"""The service publishes no API docs or schema; the health check still answers."""

import pytest
from fastapi.testclient import TestClient

from main import app


@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json", "/docs/oauth2-redirect"])
def test_docs_and_schema_are_not_served(path: str) -> None:
    assert TestClient(app).get(path).status_code == 404


def test_health_still_answers() -> None:
    response = TestClient(app).get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
