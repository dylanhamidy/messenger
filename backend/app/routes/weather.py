import asyncio

import httpx
from fastapi import APIRouter, HTTPException, Query

router = APIRouter(prefix="/api/weather", tags=["weather"])

OPEN_METEO = "https://api.open-meteo.com/v1/forecast"
NOMINATIM = "https://nominatim.openstreetmap.org/reverse"
NOMINATIM_HEADERS = {"User-Agent": "hw5-messenger/1.0"}


async def _fetch_weather(client: httpx.AsyncClient, lat: float, lon: float) -> dict:
    resp = await client.get(
        OPEN_METEO,
        params={
            "latitude": lat,
            "longitude": lon,
            "current": "temperature_2m,weather_code,precipitation_probability",
            "daily": "temperature_2m_max,temperature_2m_min,precipitation_probability_max",
            "temperature_unit": "celsius",
            "timezone": "auto",
            "forecast_days": 1,
        },
    )
    resp.raise_for_status()
    return resp.json()


async def _fetch_city(client: httpx.AsyncClient, lat: float, lon: float) -> str:
    try:
        resp = await client.get(
            NOMINATIM,
            params={"lat": lat, "lon": lon, "format": "json"},
            headers=NOMINATIM_HEADERS,
        )
        resp.raise_for_status()
        addr = resp.json().get("address", {})
        city = (
            addr.get("city")
            or addr.get("town")
            or addr.get("village")
            or addr.get("municipality")
            or addr.get("county")
            or ""
        )
        return city
    except Exception:
        return ""


@router.get("")
async def get_weather(
    lat: float = Query(..., ge=-90, le=90),
    lon: float = Query(..., ge=-180, le=180),
):
    async with httpx.AsyncClient(timeout=10) as client:
        try:
            weather_task = _fetch_weather(client, lat, lon)
            city_task = _fetch_city(client, lat, lon)
            weather_data, city = await asyncio.gather(weather_task, city_task)
        except httpx.HTTPError as e:
            raise HTTPException(status_code=502, detail=f"Weather upstream error: {e}")

    daily = weather_data.get("daily", {})
    return {
        "current": weather_data["current"],
        "daily_high": (daily.get("temperature_2m_max") or [None])[0],
        "daily_low": (daily.get("temperature_2m_min") or [None])[0],
        "rain_chance": (daily.get("precipitation_probability_max") or [None])[0],
        "city": city,
    }
