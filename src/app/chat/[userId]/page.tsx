'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter, useParams } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase'
import type { User } from '@supabase/supabase-js'

type Message = {
  id: string
  content: string
  sender_id: string
  created_at: string
  updated_at: string
}

type Profile = { id: string; username: string }

export default function ChatPage() {
  const [user, setUser] = useState<User | null>(null)
  const [friend, setFriend] = useState<Profile | null>(null)
  const [isFriend, setIsFriend] = useState<boolean | null>(null) // null = loading
  const [messages, setMessages] = useState<Message[]>([])
  const [newMessage, setNewMessage] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editContent, setEditContent] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)
  const router = useRouter()
  const params = useParams()
  const friendId = params.userId as string
  const supabase = createClient()

  // Auth check
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (!data.user) return router.push('/')
      setUser(data.user)
    })
  }, [])

  // Load data once user is available
  useEffect(() => {
    if (!user) return
    fetchFriendProfile()
    checkFriendship()
  }, [user])

  // Load messages + realtime once friendship is confirmed
  useEffect(() => {
    if (!user || !isFriend) return
    fetchMessages()

    const convId = getConvId(user.id, friendId)
    const channel = supabase
      .channel(`chat-${convId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages', filter: `conversation_id=eq.${convId}` },
        fetchMessages
      )
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  }, [user, isFriend])

  // Scroll to bottom
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  function getConvId(a: string, b: string) {
    return [a, b].sort().join('_')
  }

  async function fetchFriendProfile() {
    const { data } = await supabase.rpc('get_profile', { user_id: friendId })
    if (data && data.length > 0) setFriend(data[0])
  }

  async function checkFriendship() {
    const { data } = await supabase.rpc('are_friends', { other_user: friendId })
    setIsFriend(!!data)
  }

  async function fetchMessages() {
    if (!user) return
    const { data, error } = await supabase.rpc('get_messages', {
      conv_id: getConvId(user.id, friendId),
    })
    if (error) console.error('fetchMessages error:', error.message)
    if (data) setMessages(data)
  }

  // CREATE
  async function sendMessage(e: React.FormEvent) {
    e.preventDefault()
    if (!newMessage.trim() || !user || !isFriend) return
    const { error } = await supabase.rpc('send_message', {
      conv_id: getConvId(user.id, friendId),
      msg_content: newMessage.trim(),
    })
    if (error) {
      console.error('sendMessage error:', error.message)
      alert('Failed to send: ' + error.message)
      return
    }
    setNewMessage('')
    fetchMessages()
  }

  // UPDATE
  async function saveEdit(id: string) {
    if (!editContent.trim()) return
    const { error } = await supabase.rpc('edit_message', {
      msg_id: id,
      new_content: editContent.trim(),
    })
    if (!error) {
      setEditingId(null)
      fetchMessages()
    }
  }

  // DELETE
  async function deleteMessage(id: string) {
    await supabase.rpc('delete_message', { msg_id: id })
    fetchMessages()
  }

  function formatTime(ts: string) {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }

  return (
    <div className="flex flex-col h-screen bg-gray-950 max-w-md mx-auto border-x border-gray-800">

      {/* Header */}
      <div className="bg-gray-900 px-4 py-3 flex items-center gap-3 border-b border-gray-800">
        <Link href="/chat" className="text-gray-400 hover:text-white p-1 -ml-1 transition-colors">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </Link>
        <div className="w-9 h-9 rounded-full bg-indigo-600 flex items-center justify-center text-white font-semibold text-sm shrink-0">
          {friend?.username[0]?.toUpperCase() ?? '?'}
        </div>
        <p className="text-white font-semibold text-sm">{friend?.username ?? '...'}</p>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-2">

        {/* Not friends yet */}
        {isFriend === false && (
          <div className="flex flex-col items-center justify-center h-full text-center px-8">
            <div className="w-14 h-14 rounded-full bg-gray-800 flex items-center justify-center mb-4">
              <svg className="w-7 h-7 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                  d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            </div>
            <p className="text-gray-400 text-sm font-medium">Not connected yet</p>
            <p className="text-gray-600 text-xs mt-1">
              You need to be friends with {friend?.username} to chat.
            </p>
            <Link href="/chat" className="mt-4 text-indigo-400 hover:text-indigo-300 text-sm">
              Go back
            </Link>
          </div>
        )}

        {/* Friendship loading */}
        {isFriend === null && (
          <p className="text-gray-600 text-sm text-center mt-8">Loading...</p>
        )}

        {/* Messages */}
        {isFriend === true && messages.length === 0 && (
          <p className="text-gray-600 text-sm text-center mt-8">
            Say hi to {friend?.username}!
          </p>
        )}

        {isFriend === true && messages.map((msg) => {
          const isMe = msg.sender_id === user?.id
          return (
            <div key={msg.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
              <div className="max-w-xs relative group">

                {/* Bubble */}
                <div className={`px-4 py-2.5 rounded-2xl ${
                  isMe
                    ? 'bg-indigo-600 text-white rounded-br-sm'
                    : 'bg-gray-800 text-white rounded-bl-sm'
                }`}>
                  {editingId === msg.id ? (
                    <div className="flex items-center gap-2">
                      <input
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') saveEdit(msg.id)
                          if (e.key === 'Escape') setEditingId(null)
                        }}
                        className="bg-transparent border-b border-white/50 outline-none text-sm flex-1 min-w-0"
                        autoFocus
                      />
                      <button onClick={() => saveEdit(msg.id)} className="text-green-400 text-xs shrink-0">Save</button>
                      <button onClick={() => setEditingId(null)} className="text-gray-300 text-xs shrink-0">×</button>
                    </div>
                  ) : (
                    <p className="text-sm break-words leading-relaxed">{msg.content}</p>
                  )}

                  <p className="text-xs text-white/40 mt-1 text-right leading-none">
                    {msg.updated_at !== msg.created_at && (
                      <span className="mr-1 italic">edited</span>
                    )}
                    {formatTime(msg.created_at)}
                  </p>
                </div>

                {/* Edit / Delete (hover, own messages only) */}
                {isMe && editingId !== msg.id && (
                  <div className="absolute -top-7 right-0 hidden group-hover:flex gap-1 bg-gray-900 border border-gray-700 rounded-lg px-1.5 py-1 shadow-xl">
                    <button
                      onClick={() => { setEditingId(msg.id); setEditContent(msg.content) }}
                      className="text-xs text-gray-300 hover:text-white px-1.5"
                    >
                      Edit
                    </button>
                    <span className="text-gray-700 text-xs">|</span>
                    <button
                      onClick={() => deleteMessage(msg.id)}
                      className="text-xs text-red-400 hover:text-red-300 px-1.5"
                    >
                      Delete
                    </button>
                  </div>
                )}
              </div>
            </div>
          )
        })}

        <div ref={bottomRef} />
      </div>

      {/* Input (only shown when friends) */}
      {isFriend === true && (
        <form
          onSubmit={sendMessage}
          className="bg-gray-900 px-4 py-3 flex gap-3 border-t border-gray-800"
        >
          <input
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            placeholder={`Message ${friend?.username ?? ''}...`}
            className="flex-1 bg-gray-800 text-white px-4 py-2 rounded-full outline-none focus:ring-2 focus:ring-indigo-500 text-sm placeholder-gray-500"
          />
          <button
            type="submit"
            disabled={!newMessage.trim()}
            className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white px-5 py-2 rounded-full text-sm font-medium transition-colors"
          >
            Send
          </button>
        </form>
      )}
    </div>
  )
}
