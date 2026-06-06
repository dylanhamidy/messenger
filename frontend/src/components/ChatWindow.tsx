import { useEffect, useRef, useState } from 'react'
import { Download, File, FileText, Film, LogOut, MessageSquare, Music, Paperclip, Search, SendHorizontal, X } from 'lucide-react'
import type { Message, Room, Me, User } from '../types'
import api from '../api/client'
import Avatar from './Avatar'
import GroupMembersModal from './GroupMembersModal'
import s from './ChatWindow.module.css'

const BROWSER_IMAGES = new Set([
  'image/jpeg', 'image/png', 'image/gif',
  'image/webp', 'image/svg+xml', 'image/avif', 'image/bmp',
])

const PRESET_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏']

function isBrowserImage(mime: string | null) {
  return mime ? BROWSER_IMAGES.has(mime) : false
}

function fileIcon(mime: string | null) {
  if (!mime) return <File size={22} />
  if (mime.startsWith('video/'))       return <Film size={22} />
  if (mime.startsWith('audio/'))       return <Music size={22} />
  if (mime === 'application/pdf')      return <FileText size={22} />
  if (mime.includes('word') || mime.includes('document')) return <FileText size={22} />
  return <File size={22} />
}

function formatBytes(n: number | null) {
  if (!n) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

function formatTs(unixSec: number): string {
  const d = new Date(unixSec * 1000)
  const now = new Date()
  const todayStr = now.toDateString()
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)

  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  if (d.toDateString() === todayStr) return time
  if (d.toDateString() === yesterday.toDateString()) return `Yesterday ${time}`
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${time}`
}

interface MsgGroup {
  key: string
  senderId: number
  senderName: string
  messages: Message[]
}

function buildGroups(messages: Message[]): MsgGroup[] {
  const groups: MsgGroup[] = []
  for (const msg of messages) {
    const minuteKey = Math.floor(msg.created_at / 60)
    const last = groups[groups.length - 1]
    if (last && last.senderId === msg.sender_id && Math.floor(last.messages[last.messages.length - 1].created_at / 60) === minuteKey) {
      last.messages.push(msg)
    } else {
      groups.push({ key: `${msg.sender_id}-${minuteKey}-${msg.id}`, senderId: msg.sender_id, senderName: msg.sender_name, messages: [msg] })
    }
  }
  return groups
}

function groupReactions(reactions: { emoji: string; user_id: number }[]) {
  const map = new Map<string, number[]>()
  for (const r of reactions) {
    const arr = map.get(r.emoji) ?? []
    arr.push(r.user_id)
    map.set(r.emoji, arr)
  }
  return map
}

interface Props {
  room: Room | null
  messages: Message[]
  me: Me | null
  users?: User[]
  typingUsernames: string[]
  memberReadIds: Map<number, number>
  onSend: (content: string, fileId?: number) => void
  onWsSend: (data: object) => void
  messagesLoading?: boolean
  wsConnected?: boolean
  onReact: (messageId: number, emoji: string) => void
  onLeave?: (roomId: number) => void
  onStartDM?: () => void
}

export default function ChatWindow({
  room, messages, me, users, typingUsernames, memberReadIds, messagesLoading, wsConnected = true, onSend, onWsSend, onReact, onLeave, onStartDM
}: Props) {
  const [draft, setDraft] = useState('')
  const [uploading, setUploading] = useState(false)
  const [hoveredMsgId, setHoveredMsgId] = useState<number | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<Message[] | null>(null)
  const [searchLoading, setSearchLoading] = useState(false)
  const [memberCount, setMemberCount] = useState<number | null>(null)
  const [showMembers, setShowMembers] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const uploadErrorTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const bottomRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isTyping = useRef(false)
  const searchDebounce = useRef<ReturnType<typeof setTimeout> | null>(null)
  const messagesRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  // auto-mark as read when at bottom
  useEffect(() => {
    if (!messages.length || !me) return
    const latest = messages[messages.length - 1]
    onWsSend({ type: 'read:mark', message_id: latest.id })
  }, [messages, me]) // eslint-disable-line react-hooks/exhaustive-deps

  // reset search when room changes
  useEffect(() => {
    setSearchOpen(false)
    setSearchQuery('')
    setSearchResults(null)
  }, [room?.id])

  useEffect(() => {
    if (!room || room.type !== 'group') { setMemberCount(null); return }
    api.get<{ id: number }[]>(`/rooms/${room.id}/members`).then((res) => setMemberCount(res.data.length))
  }, [room?.id])

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      submit()
    }
  }

  function handleDraftChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    setDraft(e.target.value)
    const el = e.target
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
    if (!isTyping.current) {
      isTyping.current = true
      onWsSend({ type: 'typing:start' })
    }
    if (typingTimer.current) clearTimeout(typingTimer.current)
    typingTimer.current = setTimeout(() => {
      isTyping.current = false
      onWsSend({ type: 'typing:stop' })
    }, 2000)
  }

  function submit() {
    const content = draft.trim()
    if (!content) return
    if (isTyping.current) {
      isTyping.current = false
      if (typingTimer.current) clearTimeout(typingTimer.current)
      onWsSend({ type: 'typing:stop' })
    }
    onSend(content)
    setDraft('')
    const ta = document.querySelector<HTMLTextAreaElement>(`.${s.input}`)
    if (ta) ta.style.height = 'auto'
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''
    setUploading(true)
    try {
      const form = new FormData()
      form.append('file', file)
      const { data } = await api.post<{ id: number }>('/files', form)
      onSend(draft.trim(), data.id)
      setDraft('')
    } catch {
      if (uploadErrorTimer.current) clearTimeout(uploadErrorTimer.current)
      setUploadError('Upload failed. Try again.')
      uploadErrorTimer.current = setTimeout(() => setUploadError(''), 4000)
    } finally {
      setUploading(false)
    }
  }

  function handleSearchChange(e: React.ChangeEvent<HTMLInputElement>) {
    const q = e.target.value
    setSearchQuery(q)
    if (searchDebounce.current) clearTimeout(searchDebounce.current)
    if (!q.trim()) { setSearchResults(null); return }
    searchDebounce.current = setTimeout(async () => {
      if (!room) return
      setSearchLoading(true)
      try {
        const { data } = await api.get<Message[]>(
          `/rooms/${room.id}/search?q=${encodeURIComponent(q.trim())}`
        )
        setSearchResults(data)
      } catch {
        setSearchResults([])
      } finally {
        setSearchLoading(false)
      }
    }, 300)
  }

  function closeSearch() {
    setSearchOpen(false)
    setSearchQuery('')
    setSearchResults(null)
  }

  function userAvatarUrl(senderId: number) {
    return users?.find((u) => u.id === senderId)?.avatar_url ?? null
  }

  // compute last-read message id from other members (for DM only)
  const otherReadMsgId = (() => {
    if (!room || room.type !== 'dm' || !me) return 0
    let max = 0
    for (const [uid, msgId] of memberReadIds) {
      if (uid !== me.id && msgId > max) max = msgId
    }
    return max
  })()

  if (!room) {
    return (
      <div className={s.window}>
        <div className={s.empty}>
          <MessageSquare size={40} className={s.emptyIcon} />
          <span className={s.emptyHeading}>No conversation open</span>
          <span className={s.emptyHint}>Pick a room from the sidebar or start a new one.</span>
          {onStartDM && (
            <button className={s.emptyAction} onClick={onStartDM}>Start a DM</button>
          )}
        </div>
      </div>
    )
  }

  const displayMessages = searchResults !== null ? searchResults : messages

  return (
    <div className={s.window}>
      <div className={s.header}>
        <div className={s.headerTitle}>
          {room.type === 'group' ? (
            <button className={s.roomNameBtn} onClick={() => setShowMembers(true)}>
              {room.name ?? `Room ${room.id}`}
            </button>
          ) : (
            <span>{room.name ?? `Room ${room.id}`}</span>
          )}
          {room.type === 'group' && memberCount !== null && (
            <span className={s.memberCount}>{memberCount} members</span>
          )}
        </div>
        <div className={s.headerRight}>
          {!searchOpen && (
            <button className={s.iconBtn} onClick={() => setSearchOpen(true)} title="Search">
              <Search size={15} />
            </button>
          )}
          {room.type === 'group' && onLeave && (
            <button className={s.iconBtn} onClick={() => onLeave(room.id)} title="Leave group">
              <LogOut size={15} />
            </button>
          )}
        </div>
      </div>

      {searchOpen && (
        <div className={s.searchBar}>
          <Search size={14} className={s.searchIcon} />
          <input
            className={s.searchInput}
            placeholder="Search messages…"
            value={searchQuery}
            onChange={handleSearchChange}
            autoFocus
          />
          {searchLoading && (
            <span className={s.searchLoading} aria-label="Searching">
              <span className={s.dot1} /><span className={s.dot2} /><span className={s.dot3} />
            </span>
          )}
          <button className={s.iconBtn} onClick={closeSearch}><X size={14} /></button>
        </div>
      )}

      <div className={s.messages} ref={messagesRef}>
        {messagesLoading && (
          <div className={s.skeletonList}>
            {[70, 45, 85, 55, 65].map((w, i) => (
              <div key={i} className={`${s.skeletonRow} ${i % 2 === 0 ? s.skeletonMine : s.skeletonTheirs}`}>
                <div className={s.skeletonBubble} style={{ width: `${w}%` }} />
              </div>
            ))}
          </div>
        )}
        {!messagesLoading && searchResults !== null && searchResults.length === 0 && (
          <div className={s.searchEmpty}>No results for "{searchQuery}"</div>
        )}
        {!messagesLoading && buildGroups(displayMessages).map((group) => {
          const mine = group.senderId === me?.id
          const total = group.messages.length
          return (
            <div key={group.key} className={`${s.group} ${mine ? s.groupMine : s.groupTheirs}`}>
              {!mine && (
                <Avatar
                  name={group.senderName}
                  avatarUrl={userAvatarUrl(group.senderId)}
                  size={28}
                />
              )}
              <div className={s.groupBody}>
                {!mine && <span className={s.senderName}>{group.senderName}</span>}

                {group.messages.map((msg, i) => {
                  const pos = total === 1 ? 'solo' : i === 0 ? 'first' : i === total - 1 ? 'last' : 'mid'
                  const isImage = isBrowserImage(msg.file_mime)
                  const reactionGroups = groupReactions(msg.reactions ?? [])
                  const isLastMineRead =
                    mine &&
                    room.type === 'dm' &&
                    msg.id <= otherReadMsgId &&
                    (i === total - 1 || group.messages[i + 1].id > otherReadMsgId)

                  return (
                    <div
                      key={msg.id}
                      className={`${s.bubble} ${mine ? s.mine : s.theirs} ${s[pos]}`}
                      onMouseEnter={() => setHoveredMsgId(msg.id)}
                      onMouseLeave={() => setHoveredMsgId(null)}
                    >
                      <div className={s.bubbleContent}>
                        {hoveredMsgId === msg.id && (
                          <div className={`${s.emojiPicker} ${mine ? s.emojiPickerLeft : s.emojiPickerRight}`}>
                            {PRESET_EMOJIS.map((emoji) => (
                              <button key={emoji} className={s.emojiBtn} onClick={() => onReact(msg.id, emoji)}>
                                {emoji}
                              </button>
                            ))}
                          </div>
                        )}

                        {msg.file_id ? (
                          <div className={`${s.bubbleInner} ${mine ? s.bubbleInnerMine : s.bubbleInnerTheirs}`}>
                            {isImage ? (
                              <a href={`/api/files/${msg.file_id}`} target="_blank" rel="noreferrer">
                                <img className={s.attachImgInner} src={`/api/files/${msg.file_id}`} alt={msg.file_name ?? 'image'} />
                              </a>
                            ) : (
                              <a
                                className={`${s.fileInner} ${mine ? s.fileInnerMine : s.fileInnerTheirs}`}
                                href={`/api/files/${msg.file_id}`}
                                download={msg.file_name ?? true}
                                target="_blank"
                                rel="noreferrer"
                              >
                                <span className={s.fileCardIcon}>{fileIcon(msg.file_mime)}</span>
                                <span className={s.fileCardInfo}>
                                  <span className={s.fileCardName}>{msg.file_name ?? 'File'}</span>
                                  <span className={s.fileCardSize}>{formatBytes(msg.file_size)}</span>
                                </span>
                                <Download size={16} className={s.fileCardDownload} />
                              </a>
                            )}
                            {msg.content && <span className={s.caption}>{msg.content}</span>}
                          </div>
                        ) : (
                          msg.content && <div className={s.text}>{msg.content}</div>
                        )}
                      </div>

                      {reactionGroups.size > 0 && (
                        <div className={s.reactions}>
                          {Array.from(reactionGroups.entries()).map(([emoji, userIds]) => (
                            <button
                              key={emoji}
                              className={`${s.reactionChip} ${me && userIds.includes(me.id) ? s.reactionChipMine : ''}`}
                              onClick={() => onReact(msg.id, emoji)}
                            >
                              {emoji} {userIds.length}
                            </button>
                          ))}
                        </div>
                      )}

                      {isLastMineRead && (
                        <span className={s.readIndicator}>✓✓ Read</span>
                      )}
                    </div>
                  )
                })}
                <span className={s.timestamp}>
                  {formatTs(group.messages[group.messages.length - 1].created_at)}
                </span>
              </div>
            </div>
          )
        })}
        <div ref={bottomRef} />
      </div>

      {!wsConnected && (
        <div className={s.reconnectPill}>Connection lost — reconnecting…</div>
      )}
      {uploadError && <div className={s.uploadError}>{uploadError}</div>}

      {typingUsernames.length > 0 && (
        <div className={s.typingBar}>
          {typingUsernames.length === 1
            ? `${typingUsernames[0]} is typing…`
            : `${typingUsernames.join(', ')} are typing…`}
        </div>
      )}

      <div className={s.inputRow}>
        <input ref={fileInputRef} type="file" style={{ display: 'none' }} onChange={handleFileChange} />
        <button
          className={s.clipBtn}
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          title="Attach file"
        >
          {uploading ? '…' : <Paperclip size={16} />}
        </button>
        <textarea
          className={s.input}
          rows={1}
          placeholder="Type a message… (Enter to send)"
          value={draft}
          onChange={handleDraftChange}
          onKeyDown={handleKeyDown}
        />
        <button className={s.sendBtn} onClick={submit} disabled={!draft.trim()} aria-label="Send message">
          <SendHorizontal size={16} />
        </button>
      </div>
      {showMembers && room.type === 'group' && (
        <GroupMembersModal
          roomId={room.id}
          roomName={room.name ?? `Room ${room.id}`}
          onClose={() => setShowMembers(false)}
        />
      )}
    </div>
  )
}
