export interface JwtClaims {
  user_id?: number;
  username?: string;
  exp?: number;
  [key: string]: unknown;
}

export interface Organisation {
  id: string;
  org_name: string;
  bio: string | null;
  logo: string | null;
  owner: number;
  owner_username: string;
  groups_count?: number;
}

export interface Group {
  id: string;
  organisation: string;
  organisation_name: string;
  group_name: string;
  group_logo: string | null;
  group_admin: number;
  admin_username: string;
  created_at: string;
  members_count: number;
}

export interface GroupMember {
  id: number;
  group: string;
  user: number;
  username: string;
  email: string;
  role: 'admin' | 'member';
  joined_at: string;
}

export interface ChatRoom {
  id: string;
  room_type: 'group_channel' | 'personal_storage';
  group_id: string | null;
  owner_id: number | null;
  name: string;
  created_by_id: number | null;
  created_at: string;
}

export interface ChatAttachment {
  id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  sha256: string | null;
  created_at: string;
}

export interface ChatMessage {
  id: string;
  room_id: string;
  group_id: string | null;
  sender_id: number;
  sender_user_id: number;
  sender_username: string;
  sender_avatar: string | null;
  content: string;
  message_type: 'text' | 'file' | 'system';
  metadata: Record<string, unknown>;
  created_at: string;
  edited_at: string | null;
  attachments: ChatAttachment[];
}

export interface PertObjective {
  id: string;
  group: string;
  group_name: string;
  task_name: string;
  description: string;
  creator: number;
  creator_username: string;
  nodes_count: number;
  edges_count: number;
  created_at: string;
  updated_at: string;
}

export interface PertNode {
  id: string;
  title: string;
  description: string;
  optimistic_time: number;
  most_likely_time: number;
  pessimistic_time: number;
  expected_time: number;
  variance: number;
  earliest_start?: number;
  earliest_finish?: number;
  latest_start?: number;
  latest_finish?: number;
  slack?: number;
  is_critical?: boolean;
}

export interface PertEdge {
  id: string;
  objective: string;
  creator: number | null;
  creator_username: string | null;
  predecessor: string;
  predecessor_title: string;
  successor: string;
  successor_title: string;
  created_at: string;
}

export interface PertGraphResponse {
  objective: PertObjective;
  project_expected_duration: number;
  critical_path_variance: number;
  critical_path_std_dev: number;
  all_critical_node_variance: number;
  critical_path: Array<{ id: string; title: string }>;
  nodes: PertNode[];
  edges: PertEdge[];
}

export interface UserProfile {
  app_user_id: number;
  user_id: number;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  avatar: string | null;
}

export interface CloudinaryUploadResult {
  url: string;
  secure_url: string;
  public_id: string;
  width: number | null;
  height: number | null;
  format: string | null;
  bytes: number | null;
}

export interface EmployeeSearchOrganisation {
  id: string;
  org_name: string;
}

export interface EmployeeSearchGroup {
  id: string;
  group_name: string;
  role: 'admin' | 'member';
}

export interface EmployeeSearchResult {
  app_user_id: number;
  user_id: number;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  avatar: string | null;
  organisations: EmployeeSearchOrganisation[];
  groups: EmployeeSearchGroup[];
}

export interface EmployeeSearchResponse {
  count: number;
  results: EmployeeSearchResult[];
}
