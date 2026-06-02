import { create } from 'zustand'

interface AuthState {
  accessToken: string | null
  setToken: (token: string) => void
  clearToken: () => void
}

export const useAuthStore = create<AuthState>((set) => ({
  accessToken: localStorage.getItem('access_token'),
  setToken: (token) => {
    localStorage.setItem('access_token', token)
    set({ accessToken: token })
  },
  clearToken: () => {
    localStorage.removeItem('access_token')
    set({ accessToken: null })
  },
}))
