import { useEffect, useState } from 'react'
import api from '../api/client'
import s from './WeatherWidget.module.css'

interface WeatherData {
  current: {
    temperature_2m: number
    weather_code: number
    precipitation_probability: number | null
  }
  daily_high: number | null
  daily_low: number | null
  rain_chance: number | null
  city: string
}

function weatherEmoji(code: number): string {
  if (code === 0) return '☀️'
  if (code <= 3) return '⛅'
  if (code <= 48) return '🌫️'
  if (code <= 55) return '🌦️'
  if (code <= 65) return '🌧️'
  if (code <= 77) return '🌨️'
  if (code <= 82) return '🌦️'
  if (code <= 86) return '❄️'
  if (code <= 99) return '⛈️'
  return '🌡️'
}

const FALLBACK_LAT = 37.5665
const FALLBACK_LON = 126.978

export default function WeatherWidget() {
  const [weather, setWeather] = useState<WeatherData | null>(null)
  const [error, setError] = useState(false)

  function fetchWeather(lat: number, lon: number) {
    api
      .get<WeatherData>(`/weather?lat=${lat}&lon=${lon}`)
      .then((res) => setWeather(res.data))
      .catch(() => setError(true))
  }

  useEffect(() => {
    function init() {
      if (!navigator.geolocation) {
        fetchWeather(FALLBACK_LAT, FALLBACK_LON)
        return
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => fetchWeather(pos.coords.latitude, pos.coords.longitude),
        () => fetchWeather(FALLBACK_LAT, FALLBACK_LON),
        { timeout: 5000 },
      )
    }
    init()
    const id = setInterval(init, 30 * 60 * 1000)
    return () => clearInterval(id)
  }, [])

  if (error) return null
  if (!weather) return <div className={s.widget}>…</div>

  const { temperature_2m, weather_code } = weather.current
  const { city, daily_high, daily_low, rain_chance } = weather

  return (
    <div className={s.widget}>
      <span className={s.emoji}>{weatherEmoji(weather_code)}</span>
      <div className={s.info}>
        <div className={s.topRow}>
          <span className={s.temp}>{Math.round(temperature_2m)}°C</span>
          {city && <span className={s.city}>{city}</span>}
        </div>
        <div className={s.bottomRow}>
          {daily_high != null && daily_low != null && (
            <span className={s.hl}>↑{Math.round(daily_high)}° ↓{Math.round(daily_low)}°</span>
          )}
          {rain_chance != null && rain_chance > 0 && (
            <span className={s.rain}>🌧 {rain_chance}%</span>
          )}
        </div>
      </div>
    </div>
  )
}
