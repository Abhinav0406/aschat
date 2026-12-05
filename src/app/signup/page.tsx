'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase'

export default function SignupPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const router = useRouter()

  async function handleSignup(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError('')

    const supabase = createClient()
    const { data, error } = await supabase.auth.signUp({ email, password })

    if (error) {
      setError(error.message)
      setLoading(false)
      return
    }

    // Explicitly create profile row — don't rely solely on the DB trigger
    if (data.user) {
      await supabase.from('profiles').upsert(
        { id: data.user.id, username: email.split('@')[0] },
        { onConflict: 'id', ignoreDuplicates: true }
      )
    }

    router.push('/chat')
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-950">
      <div className="bg-gray-900 p-8 rounded-2xl w-80 shadow-xl">
        <h1 className="text-white text-xl font-semibold mb-1 text-center">Create Account</h1>
        <p className="text-gray-500 text-sm text-center mb-6">Sign up to get started</p>

        <form onSubmit={handleSignup} className="space-y-3">
          <input
            type="email"
            placeholder="Email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            className="w-full bg-gray-800 text-white px-4 py-2.5 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
            required
          />
          <input
            type="password"
            placeholder="Password (min 6 characters)"
            value={password}
            onChange={e => setPassword(e.target.value)}
            minLength={6}
            className="w-full bg-gray-800 text-white px-4 py-2.5 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
            required
          />

          {error && (
            <p className="text-red-400 text-xs">{error}</p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white py-2.5 rounded-lg text-sm font-medium transition-colors"
          >
            {loading ? 'Creating account...' : 'Sign Up'}
          </button>
        </form>

        <p className="text-gray-500 text-xs text-center mt-4">
          Already have an account?{' '}
          <Link href="/" className="text-indigo-400 hover:text-indigo-300">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  )
}
