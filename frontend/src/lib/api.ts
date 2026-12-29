import type {
  ChatMessage,
  ChatRoom,
  CloudinaryUploadResult,
  EmployeeSearchResponse,
  Group,
  GroupMember,
  JwtClaims,
  Organisation,
  PertEdge,
  PertGraphResponse,
  PertNode,
  PertObjective,
  UserProfile,
} from '../types/api';

export const API_BASE = (import.meta.env.VITE_API_BASE || 'http://localhost:8000').replace(/\/+$/, '');
export const WS_BASE = (import.meta.env.VITE_WS_BASE || 'http://localhost:8080').replace(/\/+$/, '');

const ACCESS_KEY = 'synapse_access_token';
const REFRESH_KEY = 'synapse_refresh_token';
const ACTIVE_GROUP_KEY = 'synapse_active_group_id';

export class ApiError extends Error {
  status: number;
  data: unknown;

  constructor(status: number, message: string, data?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

export function getAccessToken(): string {
  return localStorage.getItem(ACCESS_KEY) || '';
}

export function getRefreshToken(): string {
  return localStorage.getItem(REFRESH_KEY) || '';
}

export function getStoredActiveGroupId(): string {
  return localStorage.getItem(ACTIVE_GROUP_KEY) || '';
}

export function setStoredActiveGroupId(groupId: string): void {
  if (groupId) {
    localStorage.setItem(ACTIVE_GROUP_KEY, groupId);
  } else {
    localStorage.removeItem(ACTIVE_GROUP_KEY);
  }
}

export function decodeJwt(token: string): JwtClaims | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const json = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(json) as JwtClaims;
  } catch {
    return null;
  }
}

type TokenListener = (access: string, refresh: string) => void;
const listeners = new Set<TokenListener>();

export function subscribeTokenChanges(fn: TokenListener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setStoredTokens(access: string, refresh?: string): void {
  if (access) localStorage.setItem(ACCESS_KEY, access);
  else localStorage.removeItem(ACCESS_KEY);

  if (refresh !== undefined) {
    if (refresh) localStorage.setItem(REFRESH_KEY, refresh);
    else localStorage.removeItem(REFRESH_KEY);
  }

  const curRefresh = refresh !== undefined ? refresh : getRefreshToken();
  listeners.forEach((fn) => fn(access, curRefresh));
}

export function clearStoredTokens(): void {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
  listeners.forEach((fn) => fn('', ''));
}

let refreshPromise: Promise<string | null> | null = null;

export async function refreshAccessTokenSingleFlight(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;

  const refresh = getRefreshToken();
  if (!refresh) {
    clearStoredTokens();
    return null;
  }

  refreshPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/core/api/token/refresh/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh }),
      });

      if (!res.ok) {
        clearStoredTokens();
        return null;
      }

      const data = (await res.json()) as { access?: string; refresh?: string };
      if (!data.access) {
        clearStoredTokens();
        return null;
      }

      setStoredTokens(data.access, data.refresh);
      return data.access;
    } catch {
      clearStoredTokens();
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

function extractErrorMessage(data: unknown, fallback: string): string {
  if (!data || typeof data !== 'object') return fallback;
  const obj = data as Record<string, unknown>;
  if (typeof obj.detail === 'string') return obj.detail;
  if (typeof obj.error === 'string') return obj.error;
  if (Array.isArray(obj.error)) return obj.error.join(' ');
  if (typeof obj.message === 'string') return obj.message;
  if (Array.isArray(obj.non_field_errors)) return obj.non_field_errors.join(' ');

  const entries = Object.entries(obj)
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`)
    .filter(Boolean);
  return entries.length > 0 ? entries.join(' | ') : fallback;
}

interface RequestOptions extends RequestInit {
  baseUrl?: string;
  auth?: boolean;
  retryOn401?: boolean;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const {
    baseUrl = API_BASE,
    auth = true,
    retryOn401 = true,
    headers: customHeaders,
    ...fetchOptions
  } = options;

  const isFormData =
    typeof FormData !== 'undefined' && fetchOptions.body instanceof FormData;

  const headers: Record<string, string> = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(customHeaders as Record<string, string> | undefined),
  };

  if (auth) {
    const token = getAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${baseUrl}${path}`, {
    ...fetchOptions,
    headers,
  });

  if (
    res.status === 401 &&
    auth &&
    retryOn401 &&
    !path.includes('/core/api/token/')
  ) {
    const newAccess = await refreshAccessTokenSingleFlight();
    if (newAccess) {
      return request<T>(path, { ...options, retryOn401: false });
    }
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!res.ok) {
    throw new ApiError(res.status, extractErrorMessage(data, `Request failed (${res.status})`), data);
  }

  return data as T;
}

// ============================================================================
// Core App (/core/)
// ============================================================================

export async function loginUser(username: string, password: string) {
  const data = await request<{ access: string; refresh: string }>('/core/api/token/', {
    method: 'POST',
    auth: false,
    body: JSON.stringify({ username, password }),
  });
  setStoredTokens(data.access, data.refresh);
  return data;
}

export async function registerUser(payload: {
  username: string;
  email: string;
  password: string;
  avatar?: string;
}) {
  return request<{ message: string; user_id: number }>('/core/api/register/', {
    method: 'POST',
    auth: false,
    body: JSON.stringify(payload),
  });
}

export async function verifyOtp(email: string, otp: number) {
  return request<{ message: string }>('/core/api/verify-otp/', {
    method: 'POST',
    auth: false,
    body: JSON.stringify({ email, otp }),
  });
}

export async function resendOtp(email: string) {
  return request<{ message: string }>('/core/api/resend-otp/', {
    method: 'POST',
    auth: false,
    body: JSON.stringify({ email }),
  });
}

export async function requestPasswordResetOtp(email: string) {
  return request<{ message: string }>('/core/api/forgot-password/', {
    method: 'POST',
    auth: false,
    body: JSON.stringify({ email }),
  });
}

export async function confirmPasswordResetOtp(payload: {
  email: string;
  otp: number;
  new_password: string;
}) {
  return request<{ message: string }>('/core/api/forgot-password/confirm/', {
    method: 'POST',
    auth: false,
    body: JSON.stringify(payload),
  });
}

export async function resetPassword(password: string, new_password: string) {
  return request<{ message: string }>('/core/api/reset-password/', {
    method: 'POST',
    body: JSON.stringify({ password, new_password }),
  });
}

export async function deleteAccount(password: string) {
  const res = await request<{ message: string }>('/core/api/delete-acc/', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
  clearStoredTokens();
  return res;
}

// ============================================================================
// Group & Organisation App (/group/)
// ============================================================================

export function fetchMyOrganisations() {
  return request<Organisation[]>('/group/my-organisations/');
}

export function fetchMyGroups() {
  return request<Group[]>('/group/my-groups/');
}

export function createOrganisation(payload: { org_name: string; bio?: string; logo?: string }) {
  return request<Organisation>('/group/organisation/register/', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchOrganisationDetails(orgId: string) {
  return request<Organisation>(`/group/organisation/${encodeURIComponent(orgId)}/`);
}

export function createGroup(payload: { organisation: string; group_name: string; group_logo?: string }) {
  return request<Group>('/group/create/', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchGroupDetails(groupId: string) {
  return request<Group>(`/group/${encodeURIComponent(groupId)}/`);
}

export function fetchGroupMembers(groupId: string) {
  return request<GroupMember[]>(`/group/${encodeURIComponent(groupId)}/members/`);
}

export function addGroupMember(groupId: string, username: string, role: 'member' | 'admin') {
  return request<GroupMember>(
    `/group/${encodeURIComponent(groupId)}/add-member/${encodeURIComponent(username)}/`,
    {
      method: 'POST',
      body: JSON.stringify({ role }),
    }
  );
}

export function removeGroupMember(groupId: string, username: string) {
  return request<{ detail: string }>(
    `/group/${encodeURIComponent(groupId)}/remove-member/${encodeURIComponent(username)}/`,
    {
      method: 'DELETE',
    }
  );
}

// ============================================================================
// Messaging Server (WS_BASE)
// ============================================================================

export function fetchGroupRooms(groupId: string) {
  return request<{ rooms: ChatRoom[] }>(`/api/rooms?groupId=${encodeURIComponent(groupId)}`, {
    baseUrl: WS_BASE,
  });
}

export function fetchPersonalRoom() {
  return request<{ room: ChatRoom }>('/api/rooms/personal', {
    baseUrl: WS_BASE,
  });
}

export function createChannelRoom(groupId: string, name: string) {
  return request<{ room: ChatRoom }>('/api/rooms', {
    baseUrl: WS_BASE,
    method: 'POST',
    body: JSON.stringify({ groupId, name }),
  });
}

export function fetchRoomMessages(roomId: string, before?: string, limit = 50) {
  const qs = new URLSearchParams({ limit: String(limit) });
  if (before) qs.set('before', before);
  return request<{ roomId: string; messages: ChatMessage[] }>(
    `/api/rooms/${encodeURIComponent(roomId)}/messages?${qs.toString()}`,
    { baseUrl: WS_BASE }
  );
}

export function createPresignedUploadUrl(
  roomId: string,
  payload: { fileName: string; mimeType: string; sizeBytes: number; sha256?: string }
) {
  return request<{
    attachment: { id: string; file_name: string; mime_type: string; size_bytes: number };
    uploadUrl: string;
    expiresInSeconds: number;
  }>(`/api/rooms/${encodeURIComponent(roomId)}/upload-url`, {
    baseUrl: WS_BASE,
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function getPresignedDownloadUrl(fileId: string) {
  return request<{
    attachmentId: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    downloadUrl: string;
    expiresInSeconds: number;
  }>(`/api/files/${encodeURIComponent(fileId)}/download-url`, {
    baseUrl: WS_BASE,
  });
}

// ============================================================================
// PERT Graph App (/pert/)
// ============================================================================

export function fetchGroupObjectives(groupId: string) {
  return request<PertObjective[]>(`/pert/groups/${encodeURIComponent(groupId)}/objectives/`);
}

export function createObjective(groupId: string, payload: { task_name: string; description?: string }) {
  return request<PertObjective>(`/pert/groups/${encodeURIComponent(groupId)}/objectives/`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateObjective(objectiveId: string, payload: { task_name?: string; description?: string }) {
  return request<PertObjective>(`/pert/objectives/${encodeURIComponent(objectiveId)}/`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function deleteObjective(objectiveId: string) {
  return request<void>(`/pert/objectives/${encodeURIComponent(objectiveId)}/`, {
    method: 'DELETE',
  });
}

export function fetchPertGraph(objectiveId: string) {
  return request<PertGraphResponse>(`/pert/objectives/${encodeURIComponent(objectiveId)}/graph/`);
}

export function createPertNode(
  objectiveId: string,
  payload: {
    title: string;
    description?: string;
    optimistic_time: number;
    most_likely_time: number;
    pessimistic_time: number;
  }
) {
  return request<PertNode>(`/pert/objectives/${encodeURIComponent(objectiveId)}/nodes/`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updatePertNode(
  nodeId: string,
  payload: Partial<{
    title: string;
    description: string;
    optimistic_time: number;
    most_likely_time: number;
    pessimistic_time: number;
  }>
) {
  return request<PertNode>(`/pert/nodes/${encodeURIComponent(nodeId)}/`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function deletePertNode(nodeId: string) {
  return request<void>(`/pert/nodes/${encodeURIComponent(nodeId)}/`, {
    method: 'DELETE',
  });
}

export function createPertEdge(objectiveId: string, predecessor: string, successor: string) {
  return request<PertEdge>(`/pert/objectives/${encodeURIComponent(objectiveId)}/edges/`, {
    method: 'POST',
    body: JSON.stringify({ predecessor, successor }),
  });
}

export function deletePertEdge(edgeId: string) {
  return request<void>(`/pert/edges/${encodeURIComponent(edgeId)}/`, {
    method: 'DELETE',
  });
}

// ============================================================================
// Profile, Cloudinary Upload & Employee Search API
// ============================================================================

export function fetchMyProfile() {
  return request<UserProfile>('/core/api/profile/');
}

export function updateMyProfile(payload: Partial<Pick<UserProfile, 'first_name' | 'last_name' | 'avatar'>>) {
  return request<UserProfile>('/core/api/profile/', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function uploadProfileAvatar(file: File) {
  const formData = new FormData();
  formData.append('avatar', file);
  return request<{
    message: string;
    avatar: string;
    cloudinary?: CloudinaryUploadResult;
    profile: UserProfile;
  }>('/core/api/profile/avatar/', {
    method: 'POST',
    body: formData,
  });
}

export function setProfileAvatarUrl(avatarUrl: string) {
  return request<{
    message: string;
    avatar: string | null;
    profile: UserProfile;
  }>('/core/api/profile/avatar/', {
    method: 'POST',
    body: JSON.stringify({ avatar: avatarUrl }),
  });
}

export function removeProfileAvatar() {
  return request<{ message: string; profile: UserProfile }>('/core/api/profile/avatar/', {
    method: 'DELETE',
  });
}

export function uploadImage(file: File, folder?: string) {
  const formData = new FormData();
  formData.append('image', file);
  if (folder) formData.append('folder', folder);
  return request<CloudinaryUploadResult>('/core/api/upload-image/', {
    method: 'POST',
    body: formData,
  });
}

export function searchEmployees(params: {
  q?: string;
  organisation_id?: string;
  group_id?: string;
  role?: 'admin' | 'member';
  include_self?: boolean;
  limit?: number;
} = {}) {
  const query = new URLSearchParams();
  if (params.q) query.set('q', params.q);
  if (params.organisation_id) query.set('organisation_id', params.organisation_id);
  if (params.group_id) query.set('group_id', params.group_id);
  if (params.role) query.set('role', params.role);
  if (params.include_self !== undefined) {
    query.set('include_self', params.include_self ? 'true' : 'false');
  }
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  const qs = query.toString();
  return request<EmployeeSearchResponse>(`/group/employees/search/${qs ? `?${qs}` : ''}`);
}
