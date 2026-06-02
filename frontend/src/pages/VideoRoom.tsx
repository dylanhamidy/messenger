import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Maximize2, Radio, Users, Volume2 } from 'lucide-react'
import api from '../api/client'
import { useAuthStore } from '../store/authStore'
import s from './VideoRoom.module.css'

const VIDEO_SRC = '/api/video/sample.mp4'
const SYNC_INTERVAL_MS = 30_000
const DRIFT_THRESHOLD_S = 2
const POSITION_SEND_MS = 2_000

interface Viewer {
  user_id: number
  username: string
  position: number
}

function formatAgo(secs: number): string {
  if (secs < 60) return `${Math.floor(secs)}s ago`
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`
  const h = Math.floor(secs / 3600)
  const m = Math.floor((secs % 3600) / 60)
  return m > 0 ? `${h}h ${m}m ago` : `${h}h ago`
}

function formatTime(s: number): string {
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${m}:${sec.toString().padStart(2, '0')}`
}

export default function VideoRoom() {
  const navigate = useNavigate()
  const { accessToken } = useAuthStore()
  const videoRef = useRef<HTMLVideoElement>(null)
  const wsRef = useRef<WebSocket | null>(null)
  const streamStartRef = useRef<number | null>(null)
  const syncedRef = useRef(false)

  const [synced, setSynced] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [viewers, setViewers] = useState<Viewer[]>([])
  const [volume, setVolume] = useState(1)
  const [agoText, setAgoText] = useState('')
  const [error, setError] = useState('')

  // WebSocket — viewer position sharing
  useEffect(() => {
    if (!accessToken) return
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws/video?token=${accessToken}`)
    wsRef.current = ws

    ws.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data)
        if (data.type === 'positions') setViewers(data.viewers)
      } catch { /* ignore */ }
    }

    return () => {
      ws.close()
      wsRef.current = null
    }
  }, [accessToken])

  // Send current position every 2s
  useEffect(() => {
    const id = setInterval(() => {
      const vid = videoRef.current
      const ws = wsRef.current
      if (vid && ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'position', time: vid.currentTime }))
      }
    }, POSITION_SEND_MS)
    return () => clearInterval(id)
  }, [])

  async function syncToStream() {
    const vid = videoRef.current
    if (!vid || !vid.duration) return
    try {
      const { data } = await api.get<{ stream_start: number }>('/video/sync')
      streamStartRef.current = data.stream_start
      const elapsed = (Date.now() / 1000 - data.stream_start) % vid.duration
      const drift = Math.abs(vid.currentTime - elapsed)
      if (!syncedRef.current || drift > DRIFT_THRESHOLD_S) {
        vid.currentTime = elapsed
      }
      syncedRef.current = true
      setSynced(true)
    } catch {
      setError('Could not sync to stream.')
    }
  }

  function handleMetadata() {
    setDuration(videoRef.current?.duration ?? 0)
    syncToStream().then(() => videoRef.current?.play().catch(() => {}))
  }

  // No pause allowed — this is a live broadcast
  function handlePause() {
    if (syncedRef.current) videoRef.current?.play()
  }

  function handleEnded() {
    syncToStream().then(() => videoRef.current?.play())
  }

  function handleTimeUpdate() {
    setCurrentTime(videoRef.current?.currentTime ?? 0)
  }

  // Periodic drift correction
  useEffect(() => {
    const id = setInterval(syncToStream, SYNC_INTERVAL_MS)
    return () => clearInterval(id)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // "Started X ago" ticker
  useEffect(() => {
    const tick = () => {
      if (streamStartRef.current) {
        setAgoText(formatAgo(Date.now() / 1000 - streamStartRef.current))
      }
    }
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [])

  function handleVolumeChange(e: React.ChangeEvent<HTMLInputElement>) {
    const v = Number(e.target.value)
    setVolume(v)
    if (videoRef.current) videoRef.current.volume = v
  }

  function handleFullscreen() {
    videoRef.current?.requestFullscreen()
  }

  const progress = duration > 0 ? (currentTime / duration) * 100 : 0

  return (
    <div className={s.page}>
      <div className={s.header}>
        <button className={s.backBtn} onClick={() => navigate('/')}>
          <ArrowLeft size={18} /> Back
        </button>
        <h1 className={s.title}>Video Room</h1>
        {synced && (
          <span className={s.liveBadge}><Radio size={11} /> LIVE</span>
        )}
      </div>

      {error && <p className={s.error}>{error}</p>}

      <div className={s.playerWrap}>
        <video
          ref={videoRef}
          className={s.video}
          preload="metadata"
          playsInline
          src={VIDEO_SRC}
          onLoadedMetadata={handleMetadata}
          onPause={handlePause}
          onEnded={handleEnded}
          onTimeUpdate={handleTimeUpdate}
        />
        {!synced && !error && (
          <div className={s.syncOverlay}>Syncing to live stream…</div>
        )}
      </div>

      <div className={s.controls}>
        {/* status row */}
        <div className={s.statusRow}>
          <span className={s.streamAge}>
            {agoText ? `Stream started ${agoText}` : 'Stream starting…'}
          </span>
          <span className={s.viewerCount}>
            <Users size={12} /> {viewers.length} watching
          </span>
        </div>

        {/* shared timeline */}
        <div className={s.timelineRow}>
          <span className={s.timeLabel}>{formatTime(currentTime)}</span>
          <div className={s.track}>
            <div className={s.fill} style={{ width: `${progress}%` }} />
            {duration > 0 && viewers
              .filter((v) => v.position > 0)
              .map((v) => (
                <div
                  key={v.user_id}
                  className={s.viewerDot}
                  style={{ left: `${(v.position / duration) * 100}%` }}
                  title={`${v.username} — ${formatTime(v.position)}`}
                />
              ))}
          </div>
          <span className={s.timeLabel}>{formatTime(duration)}</span>
        </div>

        {/* volume + fullscreen */}
        <div className={s.bottomRow}>
          <div className={s.volumeGroup}>
            <Volume2 size={14} className={s.volIcon} />
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              onChange={handleVolumeChange}
              className={s.volumeSlider}
            />
          </div>
          <button className={s.fsBtn} onClick={handleFullscreen} title="Fullscreen">
            <Maximize2 size={15} />
          </button>
        </div>
      </div>
    </div>
  )
}
