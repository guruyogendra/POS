export interface SessionUser {
  userId: string
  email: string | null
}

export interface AuthPort {
  /** 'supabase' in production; 'preview' only in the dev preview. */
  readonly kind: 'supabase' | 'preview'
  getSession(): Promise<SessionUser | null>
  onChange(callback: (user: SessionUser | null) => void): () => void
  signInWithPassword(email: string, password: string): Promise<void>
  signOut(): Promise<void>
}
