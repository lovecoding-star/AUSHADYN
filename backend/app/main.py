from datetime import date, datetime, timedelta
from typing import Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy import Column, Float, ForeignKey, Integer, String, Date, DateTime, Boolean, Text, create_engine, select
from sqlalchemy.orm import declarative_base, relationship, sessionmaker

DATABASE_URL = "sqlite:///./aushadyn.db"
engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False})
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)
Base = declarative_base()


class Facility(Base):
    __tablename__ = "facilities"
    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)
    type = Column(String, nullable=False)
    location = Column(String, nullable=False)
    status = Column(String, default="Healthy")


class Medicine(Base):
    __tablename__ = "medicines"
    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)
    category = Column(String, nullable=False)
    unit = Column(String, default="units")


class Inventory(Base):
    __tablename__ = "inventory"
    id = Column(Integer, primary_key=True)
    facility_id = Column(Integer, ForeignKey("facilities.id"), nullable=False)
    medicine_id = Column(Integer, ForeignKey("medicines.id"), nullable=False)
    quantity = Column(Integer, nullable=False)
    safety_stock = Column(Integer, nullable=False)
    reorder_threshold = Column(Integer, nullable=False)
    daily_consumption = Column(Float, nullable=False)
    lead_time = Column(Integer, nullable=False)
    supplier = Column(String, nullable=False)


class Batch(Base):
    __tablename__ = "batches"
    id = Column(Integer, primary_key=True)
    medicine_id = Column(Integer, ForeignKey("medicines.id"), nullable=False)
    facility_id = Column(Integer, ForeignKey("facilities.id"), nullable=False)
    batch_number = Column(String, nullable=False)
    quantity = Column(Integer, nullable=False)
    expiry_date = Column(Date, nullable=False)
    received_date = Column(Date, nullable=False)
    eligible = Column(Boolean, default=True)


class Redistribution(Base):
    __tablename__ = "redistribution"
    id = Column(Integer, primary_key=True)
    source_facility_id = Column(Integer, ForeignKey("facilities.id"), nullable=False)
    destination_facility_id = Column(Integer, ForeignKey("facilities.id"), nullable=False)
    medicine_id = Column(Integer, ForeignKey("medicines.id"), nullable=False)
    batch_id = Column(Integer, ForeignKey("batches.id"), nullable=False)
    quantity = Column(Integer, nullable=False)
    score = Column(Integer, nullable=False)
    status = Column(String, default="Proposed")
    explanation = Column(Text, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)


class Notification(Base):
    __tablename__ = "notifications"
    id = Column(Integer, primary_key=True)
    title = Column(String, nullable=False)
    message = Column(String, nullable=False)
    severity = Column(String, nullable=False)
    read = Column(Boolean, default=False)
    created_at = Column(DateTime, default=datetime.utcnow)


class InventorySchema(BaseModel):
    facility_id: int
    medicine_id: int
    quantity: int = Field(ge=0)
    safety_stock: int = Field(ge=0)
    reorder_threshold: int = Field(ge=0)
    daily_consumption: float = Field(gt=0)
    lead_time: int = Field(ge=1)
    supplier: str


Base.metadata.create_all(engine)

app = FastAPI(title="AUSHADYN Intelligence API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def seed():
    db = SessionLocal()
    if db.query(Facility).count():
        db.close()
        return
    facilities = [
        Facility(name="Central Care Hospital", type="Tertiary Hospital", location="North District"),
        Facility(name="Riverside Medical Centre", type="Community Hospital", location="East District"),
        Facility(name="Greenwood Clinic", type="Primary Clinic", location="West District"),
        Facility(name="St. Anne District Hospital", type="District Hospital", location="South District"),
        Facility(name="Harbour Community Health", type="Community Health", location="Coastal District"),
    ]
    db.add_all(facilities)
    db.flush()
    medicine_names = [
        ("Amoxicillin 500mg", "Antibiotics"), ("Insulin Glargine", "Diabetes"),
        ("Metformin 500mg", "Diabetes"), ("Atorvastatin 20mg", "Cardiovascular"),
        ("Salbutamol Inhaler", "Respiratory"), ("Paracetamol 500mg", "Analgesics"),
        ("Azithromycin 250mg", "Antibiotics"), ("Omeprazole 20mg", "Gastrointestinal"),
        ("Amlodipine 5mg", "Cardiovascular"), ("ORS Sachets", "Critical Care"),
        ("Losartan 50mg", "Cardiovascular"), ("Dextrose 5% IV", "Critical Care"),
        ("Cetirizine 10mg", "Antihistamines"), ("Vitamin D3", "Supplements"),
        ("Adrenaline Injection", "Emergency"),
    ]
    medicines = [Medicine(name=n, category=c) for n, c in medicine_names]
    db.add_all(medicines)
    db.flush()
    for i, medicine in enumerate(medicines):
        for f, facility in enumerate(facilities):
            if (i + f) % 7 == 0:
                qty, safety, daily = 18, 45, 7.0
            elif (i * 3 + f) % 5 == 0:
                qty, safety, daily = 420, 70, 9.0
            else:
                qty, safety, daily = 150 + ((i * 37 + f * 53) % 190), 35 + (i % 3) * 15, 4.0 + (i % 5)
            db.add(Inventory(
                facility_id=facility.id, medicine_id=medicine.id, quantity=qty,
                safety_stock=safety, reorder_threshold=safety + 20,
                daily_consumption=daily, lead_time=3 + (i % 5),
                supplier=["NovaMed", "HealthSource", "MedCore"][i % 3],
            ))
            for b in range(1, 3):
                batch_qty = qty // 2 if b == 1 else qty - qty // 2
                expiry = date.today() + timedelta(days=4 + i * 9 + f * 11) if i == 5 and f == 2 else date.today() + timedelta(days=120 + i * 11 + b * 23)
                db.add(Batch(medicine_id=medicine.id, facility_id=facility.id,
                             batch_number=f"AU-{i+1:02d}-{f+1:02d}-{b}", quantity=batch_qty,
                             expiry_date=expiry, received_date=date.today()-timedelta(days=30),
                             eligible=True))
    db.flush()
    source = db.execute(select(Inventory).where(Inventory.facility_id == 3, Inventory.quantity > 300)).scalars().first()
    destination = db.execute(select(Inventory).where(Inventory.facility_id == 2, Inventory.quantity < 40)).scalars().first()
    if source and destination:
        batch = db.execute(select(Batch).where(Batch.facility_id == source.facility_id, Batch.medicine_id == source.medicine_id, Batch.quantity > 0)).scalars().first()
        if batch:
            db.add(Redistribution(source_facility_id=source.facility_id,
                                  destination_facility_id=destination.facility_id,
                                  medicine_id=source.medicine_id, batch_id=batch.id,
                                  quantity=min(40, source.quantity - source.safety_stock),
                                  score=91,
                                  explanation="Shortage severity is high, surplus remains above the source safety stock, and the selected batch has sufficient shelf life for transport."))
    db.add_all([
        Notification(title="Critical stockout risk", message="Riverside Medical Centre may run out of Amoxicillin within 3 days.", severity="critical"),
        Notification(title="Expiry risk detected", message="One Paracetamol batch expires within 7 days.", severity="warning"),
        Notification(title="Redistribution opportunity", message="Greenwood Clinic surplus can address Riverside demand.", severity="info"),
    ])
    db.commit()
    db.close()


seed()


def risk_for(item: Inventory):
    if item.daily_consumption <= 0:
        return "Insufficient Data"
    days = item.quantity / item.daily_consumption
    projected = item.quantity - item.daily_consumption * item.lead_time
    if projected < item.safety_stock * 0.25 or days <= item.lead_time:
        return "Critical"
    if projected < item.safety_stock:
        return "High"
    if item.quantity <= item.reorder_threshold:
        return "Moderate"
    return "Healthy"


@app.get("/api/health")
def health():
    return {"status": "healthy", "database": "sqlite", "timestamp": datetime.utcnow().isoformat()}


@app.get("/api/facilities")
def facilities():
    db = SessionLocal()
    rows = db.query(Facility).all()
    result = [{"id": r.id, "name": r.name, "type": r.type, "location": r.location, "status": r.status} for r in rows]
    db.close()
    return result


@app.post("/api/facilities")
def create_facility(payload: dict):
    db = SessionLocal()
    row = Facility(name=payload["name"], type=payload["type"], location=payload["location"], status="Healthy")
    db.add(row)
    db.commit()
    db.refresh(row)
    db.close()
    return {"id": row.id, "name": row.name, "type": row.type, "location": row.location}


@app.get("/api/inventory")
def inventory(q: Optional[str] = None, facility_id: Optional[int] = None, category: Optional[str] = None):
    db = SessionLocal()
    rows = db.query(Inventory).all()
    result = []
    for r in rows:
        medicine = db.get(Medicine, r.medicine_id)
        facility = db.get(Facility, r.facility_id)
        if q and q.lower() not in medicine.name.lower():
            continue
        if facility_id and r.facility_id != facility_id:
            continue
        if category and medicine.category != category:
            continue
        result.append({
            "id": r.id, "medicine": medicine.name, "medicine_id": r.medicine_id,
            "category": medicine.category, "facility": facility.name, "facility_id": r.facility_id,
            "quantity": r.quantity, "safety_stock": r.safety_stock,
            "reorder_threshold": r.reorder_threshold, "daily_consumption": r.daily_consumption,
            "lead_time": r.lead_time, "supplier": r.supplier, "status": risk_for(r),
        })
    db.close()
    return result


@app.post("/api/inventory")
def add_inventory(payload: InventorySchema):
    db = SessionLocal()
    row = Inventory(**payload.model_dump())
    db.add(row)
    db.commit()
    db.refresh(row)
    db.close()
    return {"id": row.id, "status": "created"}


@app.put("/api/inventory/{inventory_id}")
def update_inventory(inventory_id: int, payload: InventorySchema):
    db = SessionLocal()
    row = db.get(Inventory, inventory_id)
    if not row:
        db.close()
        raise HTTPException(404, "Inventory record not found")
    for key, value in payload.model_dump().items():
        setattr(row, key, value)
    db.commit()
    db.close()
    return {"id": inventory_id, "status": "updated"}


@app.delete("/api/inventory/{inventory_id}")
def delete_inventory(inventory_id: int):
    db = SessionLocal()
    row = db.get(Inventory, inventory_id)
    if not row:
        db.close()
        raise HTTPException(404, "Inventory record not found")
    db.delete(row)
    db.commit()
    db.close()
    return {"status": "deleted"}


@app.get("/api/predictions")
def predictions():
    db = SessionLocal()
    result = []
    for r in db.query(Inventory).all():
        medicine = db.get(Medicine, r.medicine_id)
        facility = db.get(Facility, r.facility_id)
        risk = risk_for(r)
        days = round(r.quantity / r.daily_consumption, 1) if r.daily_consumption else None
        projected = r.quantity - r.daily_consumption * r.lead_time
        action = "Review replenishment" if risk in ("Critical", "High") else "Continue monitoring"
        if r.quantity > r.safety_stock * 3:
            action = "Consider redistribution"
        result.append({
            "id": r.id, "medicine": medicine.name, "facility": facility.name,
            "quantity": r.quantity, "daily_consumption": r.daily_consumption,
            "stockout_date": (date.today() + timedelta(days=int(days))).isoformat() if days else None,
            "days": days, "safety_stock": r.safety_stock, "lead_time": r.lead_time,
            "projected": round(projected, 1), "risk": risk, "action": action,
        })
    db.close()
    return result


@app.get("/api/expiry")
def expiry():
    db = SessionLocal()
    result = []
    for b in db.query(Batch).all():
        remaining = (b.expiry_date - date.today()).days
        if remaining < 0:
            level = "Expired"
        elif remaining <= 7:
            level = "Expiring 7 days"
        elif remaining <= 30:
            level = "Expiring 30 days"
        elif remaining <= 60:
            level = "Expiring 60 days"
        else:
            level = "Long-term"
        result.append({
            "id": b.id, "batch": b.batch_number,
            "medicine": db.get(Medicine, b.medicine_id).name,
            "facility": db.get(Facility, b.facility_id).name,
            "quantity": b.quantity, "expiry_date": b.expiry_date.isoformat(),
            "days_remaining": remaining, "risk": level, "eligible": b.eligible,
        })
    db.close()
    return sorted(result, key=lambda x: x["days_remaining"])


@app.get("/api/redistribution")
def redistribution():
    db = SessionLocal()
    result = []
    for r in db.query(Redistribution).all():
        source = db.get(Facility, r.source_facility_id)
        destination = db.get(Facility, r.destination_facility_id)
        medicine = db.get(Medicine, r.medicine_id)
        batch = db.get(Batch, r.batch_id)
        result.append({
            "id": r.id, "source": source.name, "destination": destination.name,
            "medicine": medicine.name, "batch": batch.batch_number,
            "quantity": r.quantity, "score": r.score, "status": r.status,
            "expiry_date": batch.expiry_date.isoformat(), "transport_hours": 6,
            "explanation": r.explanation,
        })
    db.close()
    return result


@app.post("/api/redistribution/{proposal_id}/approve")
def approve(proposal_id: int):
    db = SessionLocal()
    r = db.get(Redistribution, proposal_id)
    if not r:
        db.close()
        raise HTTPException(404, "Proposal not found")
    if r.status != "Proposed":
        db.close()
        raise HTTPException(409, "Proposal has already been processed")
    source = db.query(Inventory).filter_by(facility_id=r.source_facility_id, medicine_id=r.medicine_id).first()
    destination = db.query(Inventory).filter_by(facility_id=r.destination_facility_id, medicine_id=r.medicine_id).first()
    batch = db.get(Batch, r.batch_id)
    if not source or not destination or not batch or batch.quantity < r.quantity:
        db.close()
        raise HTTPException(409, "Proposal is no longer feasible")
    if batch.expiry_date <= date.today() or not batch.eligible:
        db.close()
        raise HTTPException(409, "Batch is not eligible")
    if source.quantity - r.quantity < source.safety_stock:
        db.close()
        raise HTTPException(409, "Source safety stock would be compromised")
    source.quantity -= r.quantity
    destination.quantity += r.quantity
    batch.quantity -= r.quantity
    r.status = "Approved"
    db.add(Notification(title="Transfer approved", message=f"{r.quantity} units of {db.get(Medicine, r.medicine_id).name} moved to {destination_facility_name(db, r.destination_facility_id)}.", severity="success"))
    db.commit()
    db.close()
    return {"status": "Approved", "proposal_id": proposal_id}


def destination_facility_name(db, facility_id):
    return db.get(Facility, facility_id).name


@app.post("/api/redistribution/{proposal_id}/reject")
def reject(proposal_id: int):
    db = SessionLocal()
    r = db.get(Redistribution, proposal_id)
    if not r:
        db.close()
        raise HTTPException(404, "Proposal not found")
    if r.status != "Proposed":
        db.close()
        raise HTTPException(409, "Proposal has already been processed")
    r.status = "Rejected"
    db.commit()
    db.close()
    return {"status": "Rejected", "proposal_id": proposal_id}


@app.get("/api/procurement")
def procurement():
    db = SessionLocal()
    result = []
    for r in db.query(Inventory).all():
        if r.quantity > r.reorder_threshold:
            continue
        medicine = db.get(Medicine, r.medicine_id)
        facility = db.get(Facility, r.facility_id)
        demand_lead = r.daily_consumption * r.lead_time
        suggested = max(0, round(r.safety_stock + demand_lead - r.quantity))
        result.append({
            "id": r.id, "medicine": medicine.name, "facility": facility.name,
            "quantity": suggested, "required_date": (date.today() + timedelta(days=max(1, r.lead_time))).isoformat(),
            "priority": "Urgent" if r.quantity < r.safety_stock else "Normal",
            "explanation": f"Protect {r.safety_stock} safety-stock units and cover {r.lead_time} days of forecast demand.",
        })
    db.close()
    return result


@app.get("/api/notifications")
def notifications():
    db = SessionLocal()
    rows = db.query(Notification).order_by(Notification.id.desc()).all()
    result = [{"id": r.id, "title": r.title, "message": r.message, "severity": r.severity, "read": r.read} for r in rows]
    db.close()
    return result


@app.get("/api/reports")
def reports():
    db = SessionLocal()
    facilities_count = db.query(Facility).count()
    inventory_rows = db.query(Inventory).all()
    result = {
        "generated_at": datetime.utcnow().isoformat(),
        "facilities": facilities_count,
        "medicines": db.query(Medicine).count(),
        "critical": sum(1 for r in inventory_rows if risk_for(r) == "Critical"),
        "expiry_risk": db.query(Batch).filter(Batch.expiry_date <= date.today()+timedelta(days=30)).count(),
    }
    db.close()
    return result
