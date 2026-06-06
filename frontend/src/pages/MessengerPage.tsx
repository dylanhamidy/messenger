import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import api from '../api/client'
import { useAuthStore } from '../store/authStore'
import { useRoomSocket } from '../hooks/useRoomSocket'
import type { ReactionEvent } from '../hooks/useRoomSocket'
import Sidebar from '../components/Sidebar'
import ChatWindow from '../components/ChatWindow'
import GroupRoomModal from '../components/GroupRoomModal'
import type { Room, Message, User, Me, Reaction } from '../types'
import s from './MessengerPage.module.css'

export default function MessengerPage() {
  const navigate = useNavigate()
  const { accessToken, clearToken } = useAuthStore()

  const [me, setMe] = useState<Me | null>(null)
  const [rooms, setRooms] = useState<Room[]>([])
  const [users, setUsers] = useState<User[]>([])
  const [activeRoomId, setActiveRoomId] = useState<number | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [wsConnected, setWsConnected] = useState(true)

  // typing indicators: userId -> {username, expiresAt}
  const [typingUsers, setTypingUsers] = useState<{ userId: number; username: string }[]>([])
  const typingTimers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map())

  // read receipts: userId -> lastReadMsgId (updated via WS events)
  const [memberReadIds, setMemberReadIds] = useState<Map<number, number>>(new Map())

  // group modal
  const [showGroupModal, setShowGroupModal] = useState(false)

  const activeRoom = rooms.find((r) => r.id === activeRoomId) ?? null

  useEffect(() => {
    Promise.all([
      api.get<Me>('/me'),
      api.get<Room[]>('/rooms'),
      api.get<User[]>('/users'),
    ]).then(([meRes, roomsRes, usersRes]) => {
      setMe(meRes.data)
      setRooms(roomsRes.data)
      setUsers(usersRes.data)
    })
  }, [])

  useEffect(() => {
    const id = setInterval(() => {
      api.get<User[]>('/users').then((res) => setUsers(res.data))
      api.get<Room[]>('/rooms').then((res) => setRooms(res.data))
    }, 10000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (!activeRoomId) { setMessages([]); return }
    setMessagesLoading(true)
    Promise.all([
      api.get<Message[]>(`/rooms/${activeRoomId}/messages`),
      api.get<{ id: number; last_read_msg_id: number }[]>(`/rooms/${activeRoomId}/members`),
    ]).then(([msgRes, memberRes]) => {
      setMessages(msgRes.data)
      setMemberReadIds(new Map(memberRes.data.map((m) => [m.id, m.last_read_msg_id])))
    }).finally(() => setMessagesLoading(false))
  }, [activeRoomId])

  // clear typing users on room change
  useEffect(() => {
    typingTimers.current.forEach((t) => clearTimeout(t))
    typingTimers.current.clear()
    setTypingUsers([])
  }, [activeRoomId])

  function handleReactionEvent(event: ReactionEvent) {
    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== event.messageId) return msg
        let reactions: Reaction[]
        if (event.action === 'add') {
          const already = msg.reactions.some(
            (r) => r.emoji === event.emoji && r.user_id === event.userId
          )
          reactions = already
            ? msg.reactions
            : [...msg.reactions, { emoji: event.emoji, user_id: event.userId }]
        } else {
          reactions = msg.reactions.filter(
            (r) => !(r.emoji === event.emoji && r.user_id === event.userId)
          )
        }
        return { ...msg, reactions }
      })
    )
  }

  const { send: sendWsEvent } = useRoomSocket(activeRoomId, accessToken, {
    onStatusChange: setWsConnected,
    onMessage: (msg) => {
      setMessages((prev) =>
        prev.some((m) => m.id === msg.id) ? prev : [...prev, { ...msg, reactions: msg.reactions ?? [] }]
      )
    },
    onTyping: (event) => {
      if (event.userId === me?.id) return
      const timers = typingTimers.current
      if (timers.has(event.userId)) clearTimeout(timers.get(event.userId)!)
      if (event.typing) {
        setTypingUsers((prev) => {
          const filtered = prev.filter((u) => u.userId !== event.userId)
          return [...filtered, { userId: event.userId, username: event.username }]
        })
        const t = setTimeout(() => {
          setTypingUsers((prev) => prev.filter((u) => u.userId !== event.userId))
          timers.delete(event.userId)
        }, 4000)
        timers.set(event.userId, t)
      } else {
        setTypingUsers((prev) => prev.filter((u) => u.userId !== event.userId))
        timers.delete(event.userId)
      }
    },
    onReadUpdate: (event) => {
      setMemberReadIds((prev) => new Map(prev).set(event.userId, event.lastReadMsgId))
    },
    onReaction: handleReactionEvent,
  })

  async function handleSendMessage(content: string, fileId?: number) {
    if (!activeRoomId) return
    const { data } = await api.post<Message>(`/rooms/${activeRoomId}/messages`, {
      content: content || null,
      file_id: fileId ?? null,
    })
    setMessages((prev) =>
      prev.some((m) => m.id === data.id) ? prev : [...prev, { ...data, reactions: data.reactions ?? [] }]
    )
  }

  async function handleStartDM(userId: number) {
    const { data } = await api.post<{ room_id: number; created: boolean }>('/rooms/dm', {
      target_user_id: userId,
    })
    const roomsRes = await api.get<Room[]>('/rooms')
    setRooms(roomsRes.data)
    setActiveRoomId(data.room_id)
  }

  async function handleGroupCreated(roomId: number) {
    setShowGroupModal(false)
    const roomsRes = await api.get<Room[]>('/rooms')
    setRooms(roomsRes.data)
    setActiveRoomId(roomId)
  }

  async function handleReact(messageId: number, emoji: string) {
    if (!me) return
    const msg = messages.find((m) => m.id === messageId)
    const alreadyReacted = msg?.reactions.some(
      (r) => r.emoji === emoji && r.user_id === me.id
    )
    if (alreadyReacted) {
      await api.delete(`/messages/${messageId}/reactions?emoji=${encodeURIComponent(emoji)}`)
    } else {
      await api.post(`/messages/${messageId}/reactions`, { emoji })
    }
  }

  async function handleLeaveRoom(roomId: number) {
    if (!window.confirm('Leave this group? You cannot undo this.')) return
    await api.delete(`/rooms/${roomId}/leave`)
    setRooms((prev) => prev.filter((r) => r.id !== roomId))
    if (activeRoomId === roomId) setActiveRoomId(null)
  }

  function handleAvatarChange(avatarUrl: string) {
    setMe((prev) => prev ? { ...prev, avatar_url: avatarUrl } : prev)
  }

  async function handleLogout() {
    try { await api.post('/auth/logout') } catch { /* ignore */ }
    clearToken()
    navigate('/login')
  }

  return (
    <div className={s.layout}>
      <Sidebar
        rooms={rooms}
        users={users}
        me={me}
        activeRoomId={activeRoomId}
        onSelectRoom={(id) => {
          setActiveRoomId(id)
          setRooms((prev) => prev.map((r) => r.id === id ? { ...r, unread_count: 0 } : r))
        }}
        onStartDM={handleStartDM}
        onCreateGroup={() => setShowGroupModal(true)}
        onLogout={handleLogout}
        onAvatarChange={handleAvatarChange}
      />
      <ChatWindow
        room={activeRoom}
        messages={messages}
        me={me}
        users={users}
        typingUsernames={typingUsers.map((u) => u.username)}
        memberReadIds={memberReadIds}
        onSend={handleSendMessage}
        onWsSend={sendWsEvent}
        messagesLoading={messagesLoading}
        wsConnected={wsConnected}
        onReact={handleReact}
        onLeave={handleLeaveRoom}
        onStartDM={me ? () => {
          const first = users.find((u) => u.id !== me.id)
          if (first) handleStartDM(first.id)
        } : undefined}
      />
      {showGroupModal && me && (
        <GroupRoomModal
          users={users}
          myId={me.id}
          onCreated={handleGroupCreated}
          onClose={() => setShowGroupModal(false)}
        />
      )}
    </div>
  )
}
