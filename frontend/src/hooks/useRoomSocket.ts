import { useCallback, useEffect, useRef } from 'react'
import type { Message } from '../types'

export interface TypingEvent {
  userId: number
  username: string
  typing: boolean
}

export interface ReadUpdateEvent {
  userId: number
  lastReadMsgId: number
}

export interface ReactionEvent {
  messageId: number
  emoji: string
  userId: number
  action: 'add' | 'remove'
}

interface Callbacks {
  onMessage: (msg: Message) => void
  onTyping?: (event: TypingEvent) => void
  onReadUpdate?: (event: ReadUpdateEvent) => void
  onReaction?: (event: ReactionEvent) => void
  onStatusChange?: (connected: boolean) => void
}

export function useRoomSocket(
  roomId: number | null,
  token: string | null,
  callbacks: Callbacks
): { send: (data: object) => void } {
  const cbRef = useRef(callbacks)
  cbRef.current = callbacks

  const wsRef = useRef<WebSocket | null>(null)

  useEffect(() => {
    if (!roomId || !token) return

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const ws = new WebSocket(
      `${protocol}//${window.location.host}/ws/rooms/${roomId}?token=${token}`
    )
    wsRef.current = ws

    ws.onopen = () => cbRef.current.onStatusChange?.(true)
    ws.onclose = () => cbRef.current.onStatusChange?.(false)

    ws.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data)
        const type = data.type

        if (!type || data.sender_id !== undefined) {
          cbRef.current.onMessage(data as Message)
          return
        }

        if (type === 'typing:update') {
          cbRef.current.onTyping?.({ userId: data.user_id, username: data.username, typing: data.typing })
        } else if (type === 'read:update') {
          cbRef.current.onReadUpdate?.({ userId: data.user_id, lastReadMsgId: data.last_read_msg_id })
        } else if (type === 'reaction:update') {
          cbRef.current.onReaction?.({ messageId: data.message_id, emoji: data.emoji, userId: data.user_id, action: data.action })
        }
      } catch {
        // ignore malformed frames
      }
    }

    const ping = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send('ping')
    }, 25000)

    return () => {
      clearInterval(ping)
      wsRef.current = null
      ws.close()
    }
  }, [roomId, token])

  const send = useCallback((data: object) => {
    const ws = wsRef.current
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(data))
    }
  }, [])

  return { send }
}
