import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import api from '../api/client'
import s from './GroupRoomModal.module.css'

interface Member {
  id: number
  username: string
  online: boolean
}

interface Props {
  roomId: number
  roomName: string
  onClose: () => void
}

export default function GroupMembersModal({ roomId, roomName, onClose }: Props) {
  const [members, setMembers] = useState<Member[]>([])

  useEffect(() => {
    api.get<Member[]>(`/rooms/${roomId}/members`).then((res) => setMembers(res.data))
  }, [roomId])

  return (
    <div className={s.overlay} onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className={s.modal}>
        <div className={s.header}>
          <span className={s.title}>{roomName}</span>
          <button className={s.closeBtn} onClick={onClose}><X size={16} /></button>
        </div>
        <span className={s.label}>{members.length} member{members.length !== 1 ? 's' : ''}</span>
        <div className={s.userList}>
          {members.map((m) => (
            <div key={m.id} className={s.userRow}>
              <span className={`${s.dot} ${m.online ? s.online : s.offline}`} />
              <span>{m.username}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
