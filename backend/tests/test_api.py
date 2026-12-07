from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_health():
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["status"] == "healthy"


def test_inventory_has_seed_data():
    response = client.get("/api/inventory")
    assert response.status_code == 200
    assert len(response.json()) >= 75


def test_negative_inventory_rejected():
    response = client.post("/api/inventory", json={
        "facility_id": 1,
        "medicine_id": 1,
        "quantity": -1,
        "safety_stock": 10,
        "reorder_threshold": 20,
        "daily_consumption": 2,
        "lead_time": 3,
        "supplier": "Test Supplier",
    })
    assert response.status_code == 422
