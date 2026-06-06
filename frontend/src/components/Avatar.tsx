import s from './Avatar.module.css'

const HUES = [25, 60, 145, 200, 250, 290, 330]

function hue(name: string) {
  let h = 0
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % HUES.length
  return HUES[h]
}

interface Props {
  name: string
  avatarUrl?: string | null
  size?: number
  onClick?: () => void
}

export default function Avatar({ name, avatarUrl, size = 32, onClick }: Props) {
  const initial = name.trim().charAt(0).toUpperCase()
  return (
    <div
      className={`${s.avatar} ${onClick ? s.clickable : ''}`}
      style={{
        width: size,
        height: size,
        background: avatarUrl ? undefined : `oklch(62% 0.18 ${hue(name)})`,
        fontSize: Math.round(size * 0.4),
      }}
      onClick={onClick}
      title={name}
    >
      {avatarUrl
        ? <img src={avatarUrl} alt={name} className={s.img} />
        : <span>{initial}</span>
      }
    </div>
  )
}
