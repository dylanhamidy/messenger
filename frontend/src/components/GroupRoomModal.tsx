import { useState } from 'react'
import { X } from 'lucide-react'
import type { User } from '../types'
import api from '../api/client'
import s from './GroupRoomModal.module.css'

interface Props {
  users: User[]
  myId: number
  onCreated: (roomId: number) => void
  onClose: () => void
}

export default function GroupRoomModal({ users, myId, onCreated, onClose }: Props) {
  const [name, setName] = useState('')
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  function toggleUser(id: number) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function handleSubmit() {
    if (!name.trim()) { setError('Group name required'); return }
    if (selected.size === 0) { setError('Select at least one member'); return }
    setError('')
    setLoading(true)
    try {
      const { data } = await api.post<{ room_id: number }>('/rooms/group', {
        name: name.trim(),
        member_ids: Array.from(selected),
      })
      onCreated(data.room_id)
    } catch {
      setError('Failed to create group')
      setLoading(false)
    }
  }

  const others = users.filter((u) => u.id !== myId)

  return (
    <div className={s.overlay} onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className={s.modal}>
        <div className={s.header}>
          <span className={s.title}>New Group</span>
          <button className={s.closeBtn} onClick={onClose}><X size={16} /></button>
        </div>

        <label className={s.label}>Group name</label>
        <input
          className={s.nameInput}
          placeholder="e.g. Team Alpha"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={64}
          autoFocus
          onKeyDown={(e) => { if (e.key === 'Enter') handleSubmit() }}
        />

        <label className={s.label}>Members</label>
        <div className={s.userList}>
          {others.map((u) => (
            <label key={u.id} className={s.userRow}>
              <input
                type="checkbox"
                checked={selected.has(u.id)}
                onChange={() => toggleUser(u.id)}
              />
              <span className={`${s.dot} ${u.online ? s.online : s.offline}`} />
              <span>{u.username}</span>
            </label>
          ))}
          {others.length === 0 && (
            <p className={s.empty}>No other users yet</p>
          )}
        </div>

        {error && <p className={s.error}>{error}</p>}

        <button className={s.submitBtn} onClick={handleSubmit} disabled={loading}>
          {loading ? 'Creating…' : 'Create Group'}
        </button>
      </div>
    </div>
  )
}
