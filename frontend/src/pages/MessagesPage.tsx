import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { io, Socket } from 'socket.io-client';
import { Download, Hash, Lock, Paperclip, Plus, Send, ShieldAlert } from 'lucide-react';
import AppLayout from '../layouts/AppLayout';
import { useAuth } from '../context/AuthContext';
import {
  ApiError,
  createChannelRoom,
  createPresignedUploadUrl,
  fetchGroupRooms,
  fetchPersonalRoom,
  fetchRoomMessages,
  getPresignedDownloadUrl,
  refreshAccessTokenSingleFlight,
  WS_BASE,
} from '../lib/api';
import type { ChatMessage, ChatRoom } from '../types/api';

async function computeSha256Hex(file: File): Promise<string | undefined> {
  if (!window.crypto?.subtle) return undefined;
  try {
    const buffer = await file.arrayBuffer();
    const hashBuffer = await window.crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return undefined;
  }
}

export default function MessagesPage() {
  const { groupId: paramGroupId } = useParams<{ groupId?: string }>();
  const { accessToken, activeGroupId, setActiveGroupId, claims } = useAuth();
  const effectiveGroupId = paramGroupId || activeGroupId;

  const [personalRoom, setPersonalRoom] = useState<ChatRoom | null>(null);
  const [groupRooms, setGroupRooms] = useState<ChatRoom[]>([]);
  const [selectedRoom, setSelectedRoom] = useState<ChatRoom | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const [connected, setConnected] = useState(false);
  const [joinedRoomId, setJoinedRoomId] = useState<string>('');
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [errorBanner, setErrorBanner] = useState('');
  const [revokedNotice, setRevokedNotice] = useState('');

  const [newChannelName, setNewChannelName] = useState('');
  const [showChannelForm, setShowChannelForm] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [uploading, setUploading] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (paramGroupId && paramGroupId !== activeGroupId) {
      setActiveGroupId(paramGroupId);
    }
  }, [paramGroupId, activeGroupId, setActiveGroupId]);

  // Load Personal Storage + Group Channels
  const loadSidebarRooms = useCallback(async () => {
    setErrorBanner('');
    try {
      const pRes = await fetchPersonalRoom();
      setPersonalRoom(pRes.room);

      let gRooms: ChatRoom[] = [];
      if (effectiveGroupId) {
        try {
          const gRes = await fetchGroupRooms(effectiveGroupId);
          gRooms = gRes.rooms;
          setGroupRooms(gRooms);
        } catch (err) {
          setGroupRooms([]);
          setErrorBanner(
            err instanceof ApiError ? err.message : 'Unable to load channels for this group.'
          );
        }
      } else {
        setGroupRooms([]);
      }

      setSelectedRoom((prev) => {
        if (prev) {
          if (prev.id === pRes.room.id) return pRes.room;
          const match = gRooms.find((r) => r.id === prev.id);
          if (match) return match;
        }
        return gRooms[0] || pRes.room;
      });
    } catch (err) {
      setErrorBanner(err instanceof ApiError ? err.message : 'Unable to reach messaging server.');
    }
  }, [effectiveGroupId]);

  useEffect(() => {
    loadSidebarRooms();
  }, [loadSidebarRooms]);

  // Socket.IO connection lifecycle
  useEffect(() => {
    if (!accessToken) return;

    const socket = io(WS_BASE, {
      auth: { token: accessToken },
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 3,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
    });

    socket.on('disconnect', () => {
      setConnected(false);
      setJoinedRoomId('');
    });

    socket.on('connect_error', async (err) => {
      setConnected(false);
      if (err.message.toLowerCase().includes('expired')) {
        await refreshAccessTokenSingleFlight();
      } else {
        setErrorBanner(err.message || 'Socket connection failed.');
      }
    });

    socket.on('token_expired', async () => {
      setConnected(false);
      await refreshAccessTokenSingleFlight();
    });

    socket.on('room:history', (payload: { roomId: string; messages: ChatMessage[] }) => {
      setMessages(payload.messages || []);
      setHasOlder((payload.messages || []).length >= 50);
    });

    socket.on('chat:message', (msg: ChatMessage) => {
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    });

    socket.on('typing:start', ({ username }: { roomId: string; username: string }) => {
      if (username === claims?.username) return;
      setTypingUsers((prev) => (prev.includes(username) ? prev : [...prev, username]));
    });

    socket.on('typing:stop', ({ username }: { roomId: string; username: string }) => {
      setTypingUsers((prev) => prev.filter((u) => u !== username));
    });

    socket.on('membership_revoked', (data: { roomId?: string; reason?: string }) => {
      setRevokedNotice(data.reason || 'Your membership in this group was revoked.');
      setJoinedRoomId('');
    });

    socket.on('unauthorized', (data: { error?: string }) => {
      setErrorBanner(data.error || 'Access denied for this room.');
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [accessToken, claims?.username]);

  // Join selected room whenever socket connects or room switches
  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || !connected || !selectedRoom) return;

    setMessages([]);
    setTypingUsers([]);
    setRevokedNotice('');
    setErrorBanner('');

    socket.emit('join_room', { roomId: selectedRoom.id }, (ack: { success: boolean; error?: string }) => {
      if (ack?.success) {
        setJoinedRoomId(selectedRoom.id);
      } else {
        setJoinedRoomId('');
        setErrorBanner(ack?.error || 'Failed to join room.');
      }
    });

    return () => {
      if (socket.connected) {
        socket.emit('leave_room', { roomId: selectedRoom.id });
      }
    };
  }, [connected, selectedRoom]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleLoadOlder = async () => {
    if (!selectedRoom || messages.length === 0 || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const res = await fetchRoomMessages(selectedRoom.id, messages[0].created_at, 50);
      setHasOlder(res.messages.length >= 50);
      setMessages((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        const older = res.messages.filter((m) => !seen.has(m.id));
        return [...older, ...prev];
      });
    } catch (err) {
      setErrorBanner(err instanceof ApiError ? err.message : 'Failed to load older messages.');
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveGroupId || !newChannelName.trim()) return;
    setErrorBanner('');
    try {
      const { room } = await createChannelRoom(effectiveGroupId, newChannelName.trim());
      setGroupRooms((prev) => [...prev, room]);
      setSelectedRoom(room);
      setNewChannelName('');
      setShowChannelForm(false);
    } catch (err) {
      setErrorBanner(err instanceof ApiError ? err.message : 'Failed to create channel.');
    }
  };

  const emitTyping = (text: string) => {
    setMessageText(text);
    const socket = socketRef.current;
    if (!socket || !selectedRoom || joinedRoomId !== selectedRoom.id) return;

    socket.emit('typing:start', { roomId: selectedRoom.id });
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      socket.emit('typing:stop', { roomId: selectedRoom.id });
    }, 1200);
  };

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    const socket = socketRef.current;
    const clean = messageText.trim();
    if (!socket || !selectedRoom || joinedRoomId !== selectedRoom.id || !clean) return;

    socket.emit('typing:stop', { roomId: selectedRoom.id });
    socket.emit(
      'chat:send',
      { roomId: selectedRoom.id, content: clean, messageType: 'text' },
      (ack: { success: boolean; error?: string }) => {
        if (ack?.success) {
          setMessageText('');
        } else {
          setErrorBanner(ack?.error || 'Failed to send message.');
        }
      }
    );
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const socket = socketRef.current;
    if (!file || !selectedRoom || !socket || joinedRoomId !== selectedRoom.id) return;

    setUploading(true);
    setErrorBanner('');
    try {
      const sha256 = await computeSha256Hex(file);
      const presigned = await createPresignedUploadUrl(selectedRoom.id, {
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        sha256,
      });

      const putRes = await fetch(presigned.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file,
      });
      if (!putRes.ok) {
        throw new Error(`Object storage upload failed (${putRes.status})`);
      }

      socket.emit(
        'chat:send',
        {
          roomId: selectedRoom.id,
          content: messageText.trim() || `Uploaded ${file.name}`,
          messageType: 'file',
          attachmentId: presigned.attachment.id,
        },
        (ack: { success: boolean; error?: string }) => {
          if (ack?.success) {
            setMessageText('');
          } else {
            setErrorBanner(ack?.error || 'Failed to link uploaded file.');
          }
        }
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadAttachment = async (fileId: string) => {
    try {
      const { downloadUrl } = await getPresignedDownloadUrl(fileId);
      window.open(downloadUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setErrorBanner(err instanceof ApiError ? err.message : 'Unable to fetch download URL.');
    }
  };

  return (
    <AppLayout>
      <div className="flex-1 flex min-h-0 max-w-7xl mx-auto w-full border-x border-hairline bg-surface">
        {/* Sidebar */}
        <aside className="w-64 sm:w-72 border-r border-hairline bg-canvas flex flex-col shrink-0">
          <div className="p-4 border-b border-hairline flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-inkMuted">
              Rooms
            </span>
            <span
              className={`inline-flex items-center gap-1.5 text-[11px] font-mono ${
                connected ? 'text-accent' : 'text-inkMuted'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full transition-colors ${
                  connected ? 'bg-accent animate-pulse' : 'bg-stone-400'
                }`}
              />
              {connected ? 'Live' : 'Offline'}
            </span>
          </div>

          <div className="p-3 space-y-5 overflow-y-auto flex-1">
            {/* Personal Storage */}
            <div className="space-y-1.5">
              <div className="px-2 text-[11px] font-semibold uppercase tracking-wider text-inkMuted">
                Personal Storage
              </div>
              {personalRoom && (
                <button
                  type="button"
                  onClick={() => setSelectedRoom(personalRoom)}
                  className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-xs transition-colors ${
                    selectedRoom?.id === personalRoom.id
                      ? 'bg-surface border border-hairline text-ink font-medium'
                      : 'text-inkMuted hover:bg-mutedSurface hover:text-ink'
                  }`}
                >
                  <Lock className="h-3.5 w-3.5 text-accent shrink-0" />
                  <span className="truncate">{personalRoom.name}</span>
                </button>
              )}
            </div>

            {/* Group Channels */}
            <div className="space-y-1.5">
              <div className="px-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-inkMuted">
                  Group Channels
                </span>
                {effectiveGroupId && (
                  <button
                    type="button"
                    onClick={() => setShowChannelForm((v) => !v)}
                    className="p-1 rounded hover:bg-mutedSurface text-inkMuted hover:text-ink"
                    title="Create channel"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div
                className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                  showChannelForm ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                }`}
              >
                <div className="overflow-hidden">
                  <form onSubmit={handleCreateChannel} className="px-1 flex gap-1.5 pb-1 pt-0.5">
                    <input
                      type="text"
                      required={showChannelForm}
                      placeholder="channel-name"
                      value={newChannelName}
                      onChange={(e) => setNewChannelName(e.target.value)}
                      className="flex-1 min-w-0 rounded border border-hairline bg-surface px-2 py-1 text-xs focus:outline-none focus:border-accent"
                    />
                    <button
                      type="submit"
                      className="px-2.5 py-1 rounded bg-accent hover:bg-accentHover text-white text-xs font-medium"
                    >
                      Add
                    </button>
                  </form>
                </div>
              </div>

              {!effectiveGroupId ? (
                <p className="px-2 text-xs text-inkMuted">
                  Select or create a group in Workspaces to view channels.
                </p>
              ) : groupRooms.length === 0 ? (
                <p className="px-2 text-xs text-inkMuted">No channels available.</p>
              ) : (
                groupRooms.map((room) => (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => setSelectedRoom(room)}
                    className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-xs transition-colors ${
                      selectedRoom?.id === room.id
                        ? 'bg-surface border border-hairline text-ink font-medium'
                        : 'text-inkMuted hover:bg-mutedSurface hover:text-ink'
                    }`}
                  >
                    <Hash className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{room.name}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </aside>

        {/* Main Chat Area */}
        <section className="flex-1 flex flex-col min-w-0 bg-surface">
          <div className="h-14 px-5 border-b border-hairline flex items-center justify-between gap-4">
            <div className="flex items-center gap-2 min-w-0">
              {selectedRoom?.room_type === 'personal_storage' ? (
                <Lock className="h-4 w-4 text-accent shrink-0" />
              ) : (
                <Hash className="h-4 w-4 text-inkMuted shrink-0" />
              )}
              <span className="font-semibold text-sm truncate">
                {selectedRoom ? selectedRoom.name : 'Select a room'}
              </span>
              {selectedRoom && (
                <span className="hidden sm:inline font-mono text-[11px] text-inkMuted">
                  {selectedRoom.room_type}
                </span>
              )}
            </div>
          </div>

          {revokedNotice && (
            <div className="px-5 py-3 bg-red-50 border-b border-red-200 text-red-800 text-xs flex items-center gap-2 animate-pop-in">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>{revokedNotice}</span>
            </div>
          )}

          {errorBanner && (
            <div className="px-5 py-2.5 bg-amber-50 border-b border-amber-200 text-amber-900 text-xs animate-pop-in">
              {errorBanner}
            </div>
          )}

          {/* Message List */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            {hasOlder && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={handleLoadOlder}
                  disabled={loadingOlder}
                  className="px-3 py-1 rounded-full border border-hairline bg-canvas hover:bg-mutedSurface text-xs text-inkMuted"
                >
                  {loadingOlder ? 'Loading...' : 'Load older messages'}
                </button>
              </div>
            )}

            {messages.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-inkMuted">
                {selectedRoom ? 'No messages yet in this room.' : 'Choose a room from the sidebar.'}
              </div>
            ) : (
              messages.map((m) => (
                <div key={m.id} className="space-y-1 max-w-2xl animate-message-in">
                  <div className="flex items-baseline gap-2">
                    <span className="text-xs font-semibold text-ink">@{m.sender_username}</span>
                    <span className="text-[11px] font-mono text-inkMuted">
                      {new Date(m.created_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="text-sm text-ink leading-relaxed whitespace-pre-wrap">{m.content}</p>
                  {Array.isArray(m.attachments) && m.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {m.attachments.map((att) => (
                        <button
                          key={att.id}
                          type="button"
                          onClick={() => handleDownloadAttachment(att.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-hairline bg-canvas hover:bg-mutedSurface text-xs font-mono text-ink"
                        >
                          <Download className="h-3 w-3 text-accent" />
                          <span>{att.file_name}</span>
                          <span className="text-inkMuted">
                            ({Math.max(1, Math.round(att.size_bytes / 1024))} KB)
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
            <div ref={messagesEndRef} />
          </div>

          {typingUsers.length > 0 && (
            <div className="px-5 py-1 text-[11px] font-mono text-inkMuted animate-fade-in">
              {typingUsers.join(', ')} typing...
            </div>
          )}

          {/* Composer */}
          <form
            onSubmit={handleSendMessage}
            className="p-4 border-t border-hairline bg-canvas flex items-center gap-2"
          >
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={handleFileUpload}
            />
            <button
              type="button"
              disabled={!selectedRoom || joinedRoomId !== selectedRoom.id || uploading}
              onClick={() => fileInputRef.current?.click()}
              title="Upload file to private storage"
              className="p-2 rounded-md border border-hairline bg-surface hover:bg-mutedSurface disabled:opacity-50 text-inkMuted hover:text-ink"
            >
              <Paperclip className="h-4 w-4" />
            </button>
            <input
              type="text"
              value={messageText}
              onChange={(e) => emitTyping(e.target.value)}
              disabled={!selectedRoom || joinedRoomId !== selectedRoom.id}
              placeholder={
                selectedRoom
                  ? `Message ${selectedRoom.name}...`
                  : 'Select a room to start messaging...'
              }
              className="flex-1 rounded-md border border-hairline bg-surface px-3 py-2 text-sm text-ink focus:outline-none focus:border-accent disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={
                !selectedRoom || joinedRoomId !== selectedRoom.id || !messageText.trim()
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-accent hover:bg-accentHover disabled:opacity-50 text-white text-sm font-medium transition-colors"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Send</span>
            </button>
          </form>
        </section>
      </div>
    </AppLayout>
  );
}
