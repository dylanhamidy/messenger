export interface Reaction {
  emoji: string
  user_id: number
}

export interface Room {
  id: number
  type: 'dm' | 'group'
  name: string | null
  created_at: number
  last_read_msg_id: number
  unread_count: number
}

export interface Message {
  id: number
  room_id: number
  sender_id: number
  sender_name: string
  content: string | null
  file_id: number | null
  file_name: string | null
  file_mime: string | null
  file_size: number | null
  created_at: number
  reactions: Reaction[]
}

export interface User {
  id: number
  username: string
  online: boolean
  avatar_url?: string | null
}

export interface Me {
  id: number
  username: string
  avatar_url?: string | null
}
