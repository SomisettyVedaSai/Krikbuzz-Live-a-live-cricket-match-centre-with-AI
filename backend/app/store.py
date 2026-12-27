"""Tiny durable key-value store on top of the app database."""

import json
from typing import Any, Optional

from .database import AsyncSessionLocal
from .models import KeyValue


async def get_json(key: str) -> Optional[Any]:
    async with AsyncSessionLocal() as db:
        row = await db.get(KeyValue, key)
        return json.loads(row.value) if row else None


async def put_json(key: str, value: Any) -> None:
    async with AsyncSessionLocal() as db:
        row = await db.get(KeyValue, key)
        text = json.dumps(value, ensure_ascii=False)
        if row:
            row.value = text
        else:
            db.add(KeyValue(key=key, value=text))
        await db.commit()
