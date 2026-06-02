import { useNavigate } from 'react-router-dom'
import { Film, Plus } from 'lucide-react'
import type { Room, User, Me } from '../types'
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
}

export default function Sidebar({ rooms, users, me, activeRoomId, onSelectRoom, onStartDM, onCreateGroup, onLogout }: Props) {
  const navigate = useNavigate()
  return (
    <aside className={s.sidebar}>
      <div className={s.header}>
        <span className={s.appName}>Messenger</span>
        <button className={s.logoutBtn} onClick={onLogout}>Logout</button>
      </div>

      <div className={s.scroll}>
        <div className={s.section}>
          <div className={s.sectionRow}>
            <p className={s.sectionLabel}>Rooms</p>
            <button className={s.addBtn} onClick={onCreateGroup} title="New group">
              <Plus size={13} />
            </button>
          </div>
          {rooms.map((room) => (
            <button
              key={room.id}
              className={`${s.roomItem} ${room.id === activeRoomId ? s.active : ''}`}
              onClick={() => onSelectRoom(room.id)}
            >
              <span className={s.roomIcon}>{room.type === 'dm' ? '◎' : '⊞'}</span>
              <span className={s.roomName}>{room.name ?? `Room ${room.id}`}</span>
            </button>
          ))}
          {rooms.length === 0 && (
            <p style={{ padding: '8px 16px', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              No rooms yet
            </p>
          )}
        </div>

        <div className={s.section}>
          <div className={s.sectionRow}><p className={s.sectionLabel}>Extras</p></div>
          <button className={s.roomItem} onClick={() => navigate('/video')}>
            <span className={s.roomIcon}><Film size={14} /></span>
            <span className={s.roomName}>Video Room</span>
          </button>
        </div>

        <div className={s.section}>
          <div className={s.sectionRow}><p className={s.sectionLabel}>Users</p></div>
          {users
            .filter((u) => u.id !== me?.id)
            .map((user) => (
              <button
                key={user.id}
                className={s.userItem}
                onClick={() => onStartDM(user.id)}
                title={`Start DM with ${user.username}`}
              >
                <span className={`${s.dot} ${user.online ? s.online : s.offline}`} />
                <span className={s.userName}>{user.username}</span>
              </button>
            ))}
        </div>
      </div>
    </aside>
  )
}
