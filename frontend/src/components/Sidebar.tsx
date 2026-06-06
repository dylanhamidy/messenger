import { useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { Film, LogOut, MessageCircle, Plus, Users } from 'lucide-react'
import type { Room, User, Me } from '../types'
import api from '../api/client'
import Avatar from './Avatar'
import WeatherWidget from './WeatherWidget'
import s from './Sidebar.module.css'

interface Props {
  rooms: Room[]
  users: User[]
  me: Me | null
  activeRoomId: number | null
  onSelectRoom: (id: number) => void
  onStartDM: (userId: number) => void
  onCreateGroup: () => void
  onLogout: () => void
  onAvatarChange?: (avatarUrl: string) => void
}

export default function Sidebar({ rooms, users, me, activeRoomId, onSelectRoom, onStartDM, onCreateGroup, onLogout, onAvatarChange }: Props) {
  const navigate = useNavigate()
  const avatarInputRef = useRef<HTMLInputElement>(null)

  async function handleAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''
    const form = new FormData()
    form.append('file', file)
    const { data } = await api.post<{ avatar_url: string }>('/users/me/avatar', form)
    onAvatarChange?.(data.avatar_url)
  }

  return (
    <aside className={s.sidebar}>
      <div className={s.header}>
        <span className={s.appName}>Messenger</span>
        <button className={s.addBtn} onClick={onCreateGroup} title="New group">
          <Plus size={14} />
        </button>
      </div>

      <div className={s.scroll}>
        <div className={s.section}>
          <p className={s.sectionLabel}>Rooms</p>
          {rooms.map((room) => (
            <button
              key={room.id}
              className={`${s.roomItem} ${room.id === activeRoomId ? s.active : ''}`}
              onClick={() => onSelectRoom(room.id)}
            >
              <span className={s.roomIcon}>{room.type === 'dm' ? <MessageCircle size={14} /> : <Users size={14} />}</span>
              <span className={s.roomName}>{room.name ?? `Room ${room.id}`}</span>
              {room.unread_count > 0 && (
                <span className={s.badge}>{room.unread_count > 99 ? '99+' : room.unread_count}</span>
              )}
            </button>
          ))}
          {rooms.length === 0 && (
            <p className={s.emptyNote}>No rooms yet</p>
          )}
        </div>

        <div className={s.section}>
          <p className={s.sectionLabel}>Extras</p>
          <button className={s.roomItem} onClick={() => navigate('/video')}>
            <span className={s.roomIcon}><Film size={14} /></span>
            <span className={s.roomName}>Video Room</span>
          </button>
        </div>

        <div className={s.section}>
          <p className={s.sectionLabel}>Users</p>
          {users
            .filter((u) => u.id !== me?.id)
            .map((user) => (
              <button
                key={user.id}
                className={s.userItem}
                onClick={() => onStartDM(user.id)}
                title={`Start DM with ${user.username}`}
              >
                <div className={s.userAvatarWrap}>
                  <Avatar name={user.username} avatarUrl={user.avatar_url} size={30} />
                  <span className={`${s.statusDot} ${user.online ? s.online : s.offline}`} />
                </div>
                <span className={s.userName}>{user.username}</span>
              </button>
            ))}
        </div>
      </div>

      <div className={s.footer}>
        <div className={s.footerWeather}><WeatherWidget /></div>
        {me && (
          <div className={s.meBar}>
            <Avatar
              name={me.username}
              avatarUrl={me.avatar_url}
              size={36}
              onClick={() => avatarInputRef.current?.click()}
            />
            <div className={s.meText}>
              <span className={s.meName}>{me.username}</span>
              <span className={s.meStatus}>Online</span>
            </div>
            <button className={s.logoutIconBtn} onClick={onLogout} title="Logout">
              <LogOut size={15} />
            </button>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={handleAvatarUpload}
            />
          </div>
        )}
      </div>
    </aside>
  )
}
