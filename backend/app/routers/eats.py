"""Stadium Eats, a DEMO of in-seat ordering.

No payment is taken, no kitchen receives the order and nothing is delivered. The status is worked out from
the clock and every response says `is_demo`. To make it real: replace `status_of` with events from a kitchen
system and add a payment provider's hosted checkout before an order is stored.
"""

import json
from datetime import datetime, timezone
from typing import Any, Dict, List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth import get_current_user
from ..database import get_db
from ..models import FoodOrder, User, utcnow
from ..schemas import OrderRequest

router = APIRouter(prefix="/api/eats", tags=["stadium eats"])

DEMO_NOTE = "This is a demo. No payment is taken and no food is prepared or delivered."
# id, name, category, price in paise, veg, description, minutes to prepare, art key
_MENU = [
    ("vada-pav", "Vada pav", "Indian snacks", 6000, True, "Spiced potato fritter in a soft bun with dry garlic chutney", 5, "bun"),
    ("samosa", "Samosa pair", "Indian snacks", 7000, True, "Two potato and pea samosas with tamarind chutney", 5, "samosa"),
    ("pav-bhaji", "Pav bhaji", "Indian snacks", 14000, True, "Buttery mashed vegetables with two toasted pav", 9, "bowl"),
    ("chaat", "Papdi chaat", "Indian snacks", 11000, True, "Crisp papdi, yoghurt, chickpeas and chutneys", 6, "bowl"),
    ("paneer-roll", "Paneer kathi roll", "Rolls and burgers", 16000, True, "Charred paneer, onion and mint chutney in a paratha", 9, "roll"),
    ("chicken-roll", "Chicken kathi roll", "Rolls and burgers", 18000, False, "Tandoori chicken, pickled onion and egg paratha", 9, "roll"),
    ("veg-burger", "Crunchy veg burger", "Rolls and burgers", 15000, True, "Corn and potato patty, slaw and chilli mayo", 8, "burger"),
    ("chicken-burger", "Grilled chicken burger", "Rolls and burgers", 19000, False, "Grilled thigh, lettuce and black pepper mayo", 10, "burger"),
    ("biryani", "Hyderabadi biryani box", "Meals", 26000, False, "Chicken dum biryani with raita", 12, "box"),
    ("veg-biryani", "Veg biryani box", "Meals", 21000, True, "Seasonal vegetable dum biryani with raita", 12, "box"),
    ("popcorn", "Butter popcorn tub", "Shareables", 13000, True, "Large tub, lightly salted", 3, "tub"),
    ("nachos", "Loaded nachos", "Shareables", 18000, True, "Cheese sauce, salsa and jalapeno", 6, "tray"),
    ("fries", "Masala fries", "Shareables", 12000, True, "Skin-on fries with chaat masala", 6, "tray"),
    ("chai", "Cutting chai", "Drinks", 4000, True, "Ginger and cardamom tea", 3, "cup"),
    ("lime-soda", "Fresh lime soda", "Drinks", 8000, True, "Sweet, salted or mixed", 3, "glass"),
    ("lassi", "Mango lassi", "Drinks", 11000, True, "Thick yoghurt and Alphonso mango", 4, "glass"),
    ("water", "Water, 500 ml", "Drinks", 3000, True, "Chilled", 1, "bottle"),
    ("kulfi", "Malai kulfi", "Desserts", 9000, True, "Slow-cooked milk and pistachio on a stick", 2, "kulfi"),
]
MENU: Dict[str, Dict[str, Any]] = {m[0]: dict(zip(("id", "name", "category", "price_paise", "veg", "description", "prep_minutes", "art"), m)) for m in _MENU}
STANDS = ["North Stand", "East Stand", "South Stand", "West Stand", "Pavilion"]
PICKUP_POINTS = ["Gate 2 counter", "Gate 5 counter", "Upper tier kiosk"]
STEPS = [("placed", "Order placed"), ("preparing", "Being prepared"), ("ready", "Ready"), ("done", "Handed over")]


def status_of(order: FoodOrder) -> Dict[str, Any]:
    """Simulated progress: a demo minute lasts four seconds."""
    created = order.created_at if order.created_at.tzinfo else order.created_at.replace(tzinfo=timezone.utc)
    prep = max(MENU[i["item_id"]]["prep_minutes"] for i in json.loads(order.items_json) if i["item_id"] in MENU)
    walk = 6 if order.fulfilment == "seat" else 2
    minutes = (datetime.now(timezone.utc) - created).total_seconds() / 4
    index = 0 if minutes < 1 else 1 if minutes < 1 + prep else 2 if minutes < 1 + prep + walk else 3
    if order.cancelled_at:
        return {"key": "cancelled", "label": "Cancelled", "index": -1, "eta_minutes": 0}
    return {"key": STEPS[index][0], "label": STEPS[index][1], "index": index, "eta_minutes": max(0, round(1 + prep + walk - minutes))}


def order_out(o: FoodOrder) -> Dict[str, Any]:
    return {
        "id": o.id, "items": json.loads(o.items_json), "total_paise": o.total_paise, "fulfilment": o.fulfilment, "location": o.location, "is_demo": o.is_demo, "note": DEMO_NOTE,
        "status": status_of(o), "steps": [label for _, label in STEPS], "created_at": o.created_at.isoformat(), "can_cancel": not o.cancelled_at and status_of(o)["index"] == 0,
    }


@router.get("/menu")
async def menu():
    return {
        "is_demo": True, "note": DEMO_NOTE, "currency": "INR", "categories": list(dict.fromkeys(m["category"] for m in MENU.values())), "items": list(MENU.values()),
        "stands": STANDS, "pickup_points": PICKUP_POINTS, "home_delivery": {"available": False, "reason": "No delivery partner is connected."},
    }


@router.post("/orders", status_code=status.HTTP_201_CREATED)
async def place_order(payload: OrderRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    if payload.fulfilment == "seat" and (payload.stand not in STANDS or not payload.row.strip() or not payload.seat.strip()):
        raise HTTPException(422, "Choose your stand, row and seat.")
    if payload.fulfilment == "pickup" and payload.stand not in PICKUP_POINTS:
        raise HTTPException(422, "Choose a pickup point.")
    lines: List[Dict[str, Any]] = []
    for item in payload.items:
        row = MENU.get(item.item_id)
        if not row:
            raise HTTPException(422, "One of those items is not on the menu.")
        # Prices come from the server's menu. The browser never sends one.
        lines.append({"item_id": row["id"], "name": row["name"], "quantity": item.quantity, "price_paise": row["price_paise"], "line_paise": row["price_paise"] * item.quantity})
    where = f"{payload.stand}, row {payload.row.strip()}, seat {payload.seat.strip()}" if payload.fulfilment == "seat" else payload.stand
    order = FoodOrder(user_id=user.id, fulfilment=payload.fulfilment, location=where, items_json=json.dumps(lines), total_paise=sum(x["line_paise"] for x in lines), is_demo=True, created_at=utcnow())
    db.add(order)
    await db.commit()
    return order_out(order)


@router.get("/orders")
async def my_orders(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(FoodOrder).where(FoodOrder.user_id == user.id).order_by(FoodOrder.id.desc()).limit(30))).scalars()
    return {"orders": [order_out(o) for o in rows], "note": DEMO_NOTE}


@router.post("/orders/{order_id}/cancel")
async def cancel_order(order_id: int, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    order = (await db.execute(select(FoodOrder).where(FoodOrder.id == order_id, FoodOrder.user_id == user.id))).scalar_one_or_none()
    if not order:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Order not found.")
    if not order_out(order)["can_cancel"]:
        raise HTTPException(status.HTTP_409_CONFLICT, "This order is already being prepared.")
    order.cancelled_at = utcnow()
    await db.commit()
    return order_out(order)
