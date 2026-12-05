'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase'
import type { User } from '@supabase/supabase-js'

type Profile = { id: string; username: string }

type IncomingRequest = {
  id: string
  from_user_id: string
  username: string
}

type Friend = {
  id: string
  username: string
  lastMessage: string | null
  lastMessageTime: string | null
}

export default function ChatListPage() {
  const [user, setUser] = useState<User | null>(null)
  const [friends, setFriends] = useState<Friend[]>([])
  const [incomingRequests, setIncomingRequests] = useState<IncomingRequest[]>([])
  const [sentRequestIds, setSentRequestIds] = useState<Set<string>>(new Set())

  const [showPeople, setShowPeople] = useState(false)
  const [allUsers, setAllUsers] = useState<Profile[]>([])
  const [loadingUsers, setLoadingUsers] = useState(false)
  const [requestError, setRequestError] = useState<string | null>(null)

  const router = useRouter()
  const supabase = createClient()

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (!data.user) return router.push('/')
      setUser(data.user)
    })
  }, [])

  useEffect(() => {
    if (!user) return
    ensureProfile().then(() => {
      fetchFriends()
      fetchIncomingRequests()
      fetchSentRequests()
    })

    const channel = supabase
      .channel('friend-requests-channel')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friend_requests' }, () => {
        fetchFriends()
        fetchIncomingRequests()
        fetchSentRequests()
      })
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  }, [user])

  async function ensureProfile() {
    await supabase.from('profiles').upsert(
      { id: user!.id, username: user!.email!.split('@')[0] },
      { onConflict: 'id', ignoreDuplicates: true }
    )
  }

  async function loadAllUsers() {
    setLoadingUsers(true)
    const { data, error } = await supabase.rpc('get_other_users')
    setLoadingUsers(false)
    if (error) console.error('loadAllUsers error:', error.message)
    if (data) setAllUsers(data)
  }

  async function fetchFriends() {
    const { data } = await supabase.rpc('get_friends')
    if (!data) return

    const enriched: Friend[] = await Promise.all(
      data.map(async (fp: Profile) => {
        const convId = [user!.id, fp.id].sort().join('_')
        const { data: msgs } = await supabase
          .from('messages')
          .select('content, created_at')
          .eq('conversation_id', convId)
          .order('created_at', { ascending: false })
          .limit(1)
        return {
          id: fp.id,
          username: fp.username,
          lastMessage: msgs?.[0]?.content ?? null,
          lastMessageTime: msgs?.[0]?.created_at ?? null,
        }
      })
    )

    enriched.sort((a, b) => {
      if (!a.lastMessageTime) return 1
      if (!b.lastMessageTime) return -1
      return new Date(b.lastMessageTime).getTime() - new Date(a.lastMessageTime).getTime()
    })

    setFriends(enriched)
  }

  async function fetchIncomingRequests() {
    const { data } = await supabase.rpc('get_incoming_requests')
    if (data) setIncomingRequests(data)
  }

  async function fetchSentRequests() {
    const { data } = await supabase.rpc('get_sent_request_ids')
    if (data) setSentRequestIds(new Set(data.map((r: any) => r.to_user_id)))
  }

  async function sendRequest(toUserId: string) {
    setRequestError(null)
    const { error } = await supabase.rpc('send_friend_request', { to_user: toUserId })
    if (error) {
      setRequestError(error.message)
    } else {
      setSentRequestIds((prev) => new Set([...prev, toUserId]))
    }
  }

  async function respondToRequest(requestId: string, status: 'accepted' | 'rejected') {
    const { error } = await supabase.rpc('respond_friend_request', {
      request_id: requestId,
      new_status: status,
    })
    if (!error) {
      setIncomingRequests((prev) => prev.filter((r) => r.id !== requestId))
      if (status === 'accepted') fetchFriends()
    }
  }

  async function logout() {
    await supabase.auth.signOut()
    router.push('/')
  }

  function formatTime(ts: string) {
    const date = new Date(ts)
    const now = new Date()
    if (date.toDateString() === now.toDateString()) {
      return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    }
    return date.toLocaleDateString([], { month: 'short', day: 'numeric' })
  }

  const friendIdSet = new Set(friends.map((f) => f.id))

  return (
    <div className="flex flex-col h-screen bg-gray-950 max-w-md mx-auto border-x border-gray-800">

      {/* Header */}
      <div className="bg-gray-900 px-4 py-4 flex items-center justify-between border-b border-gray-800">
        <div>
          <h1 className="text-white font-bold text-lg">Chats</h1>
          <p className="text-gray-500 text-xs truncate max-w-[160px]">{user?.email}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              const next = !showPeople
              setShowPeople(next)
              if (next) loadAllUsers()
            }}
            className={`text-xs px-3 py-1.5 rounded-full font-medium transition-colors ${
              showPeople ? 'bg-gray-700 text-white' : 'bg-indigo-600 hover:bg-indigo-700 text-white'
            }`}
          >
            {showPeople ? '✕ Close' : '+ Find People'}
          </button>
          <button onClick={logout} className="text-gray-500 hover:text-white text-sm">
            Sign Out
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">

        {/* Error banner */}
        {requestError && (
          <div className="bg-red-900/50 border border-red-700 text-red-300 text-xs px-4 py-2 flex justify-between items-center">
            <span>{requestError}</span>
            <button onClick={() => setRequestError(null)} className="ml-2 text-red-400 hover:text-red-200">✕</button>
          </div>
        )}

        {/* ── FIND PEOPLE PANEL ── */}
        {showPeople && (
          <div className="border-b-4 border-gray-800">
            <p className="text-gray-400 text-xs font-semibold uppercase tracking-wider px-4 pt-3 pb-1">
              All Users
            </p>

            {loadingUsers && (
              <p className="text-gray-500 text-sm px-4 py-3">Loading...</p>
            )}

            {!loadingUsers && allUsers.length === 0 && (
              <p className="text-gray-600 text-sm px-4 py-3">No other users found.</p>
            )}

            {!loadingUsers && allUsers.map((profile) => {
              const isFriend = friendIdSet.has(profile.id)
              const requested = sentRequestIds.has(profile.id)

              return (
                <div key={profile.id} className="flex items-center justify-between px-4 py-3 hover:bg-gray-900 transition-colors">
                  <div className="flex items-center gap-3">
                    <Avatar name={profile.username} />
                    <p className="text-white text-sm font-medium">{profile.username}</p>
                  </div>

                  {isFriend ? (
                    <Link
                      href={`/chat/${profile.id}`}
                      className="bg-green-700 hover:bg-green-600 text-white text-xs px-3 py-1.5 rounded-full"
                    >
                      Message
                    </Link>
                  ) : requested ? (
                    <span className="text-gray-500 text-xs border border-gray-700 rounded-full px-3 py-1">
                      Requested
                    </span>
                  ) : (
                    <button
                      onClick={() => sendRequest(profile.id)}
                      className="bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white text-xs px-3 py-1.5 rounded-full transition-all"
                    >
                      Add
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {/* ── INCOMING FRIEND REQUESTS ── */}
        {incomingRequests.length > 0 && (
          <div className="border-b border-gray-800">
            <p className="text-gray-400 text-xs font-semibold uppercase tracking-wider px-4 pt-3 pb-1">
              Friend Requests ({incomingRequests.length})
            </p>
            {incomingRequests.map((req) => (
              <div key={req.id} className="flex items-center justify-between px-4 py-3 hover:bg-gray-900">
                <div className="flex items-center gap-3">
                  <Avatar name={req.username ?? '?'} color="bg-purple-600" />
                  <div>
                    <p className="text-white text-sm font-medium">{req.username}</p>
                    <p className="text-gray-500 text-xs">wants to connect</p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => respondToRequest(req.id, 'accepted')}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs px-3 py-1.5 rounded-full"
                  >
                    Accept
                  </button>
                  <button
                    onClick={() => respondToRequest(req.id, 'rejected')}
                    className="bg-gray-700 hover:bg-gray-600 text-white text-xs px-3 py-1.5 rounded-full"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ── CHATS LIST ── */}
        {friends.length > 0 && (
          <div>
            <p className="text-gray-400 text-xs font-semibold uppercase tracking-wider px-4 pt-3 pb-1">
              Chats
            </p>
            {friends.map((friend) => (
              <Link
                key={friend.id}
                href={`/chat/${friend.id}`}
                className="flex items-center gap-3 px-4 py-3 hover:bg-gray-900 active:bg-gray-800 transition-colors border-b border-gray-800/50"
              >
                <Avatar name={friend.username} size="lg" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-white font-semibold text-sm">{friend.username}</p>
                    {friend.lastMessageTime && (
                      <p className="text-gray-500 text-xs shrink-0">{formatTime(friend.lastMessageTime)}</p>
                    )}
                  </div>
                  <p className="text-gray-500 text-xs truncate mt-0.5">
                    {friend.lastMessage ?? 'Tap to start chatting'}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        )}

        {/* Empty state */}
        {friends.length === 0 && incomingRequests.length === 0 && !showPeople && (
          <div className="flex flex-col items-center justify-center h-64 text-center px-8">
            <div className="w-14 h-14 rounded-full bg-gray-800 flex items-center justify-center mb-4">
              <svg className="w-7 h-7 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                  d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
              </svg>
            </div>
            <p className="text-gray-400 text-sm font-medium">No chats yet</p>
            <p className="text-gray-600 text-xs mt-1">Tap "+ Find People" to get started</p>
          </div>
        )}

      </div>
    </div>
  )
}

function Avatar({ name, color = 'bg-indigo-600', size = 'md' }: {
  name: string; color?: string; size?: 'md' | 'lg'
}) {
  const sizeClass = size === 'lg' ? 'w-12 h-12 text-base' : 'w-9 h-9 text-sm'
  return (
    <div className={`${sizeClass} ${color} rounded-full flex items-center justify-center text-white font-bold shrink-0`}>
      {name[0]?.toUpperCase() ?? '?'}
    </div>
  )
}
