export type AppRole = 'owner' | 'admin' | 'member';
export type ThemeMode = 'light' | 'dark' | 'system';
export type LanguageCode = 'en' | 'fa';
export type VisibilityLevel = 'everyone' | 'contacts' | 'nobody';
export type CommunityVisibility = 'public' | 'private';
export type PartyStatus = 'proposed' | 'approved' | 'completed' | 'cancelled';
export type PartyRsvpStatus = 'coming' | 'late' | 'not_coming';
export type ExpenseSplitMode = 'shared' | 'individual';
export type ReportStatus = 'open' | 'reviewing' | 'resolved' | 'dismissed';

export interface Profile {
  id: string;
  username: string;
  display_name: string;
  bio: string;
  avatar_url: string | null;
  cover_url: string | null;
  birthday: string | null;
  personal_status: string;
  profile_theme_color: string;
  is_online: boolean;
  last_seen_at: string | null;
  is_suspended?: boolean;
  restriction_reason?: string | null;
  restricted_until?: string | null;
  created_at: string;
  updated_at: string;
}

export interface UserSettings {
  user_id: string;
  theme_mode: ThemeMode;
  language: LanguageCode;
  hide_online_status: boolean;
  last_seen_visibility: VisibilityLevel;
  avatar_visibility: VisibilityLevel;
  birthday_visibility: VisibilityLevel;
  app_lock_enabled: boolean;
  two_factor_enabled: boolean;
  chat_wallpaper: string;
  bubble_color: string;
  glass_transparency: number;
  font_size: 'sm' | 'md' | 'lg';
  typeface: string;
  bubble_shape: 'rounded' | 'pill' | 'sharp';
  show_timestamps: boolean;
  show_read_receipts: boolean;
  show_typing_indicators: boolean;
  video_autoplay: boolean;
  voice_playback_speed: number;
  default_photo_quality: 'compressed' | 'high' | 'original';
  default_video_quality: '360p' | '480p' | '720p' | '1080p' | '4k';
  notify_private: boolean;
  notify_groups: boolean;
  notify_channels: boolean;
  notify_mentions: boolean;
  notify_replies: boolean;
  notify_requests: boolean;
  notify_parties: boolean;
  notify_birthdays: boolean;
  notify_announcements: boolean;
  notification_sound: string;
  dnd_enabled: boolean;
  dnd_start: string | null;
  dnd_end: string | null;
  lockscreen_preview: boolean;
  auto_download_wifi: boolean;
  auto_download_mobile: boolean;
  auto_download_roaming: boolean;
  max_auto_download_mb: number;
  bandwidth_limit_kbps: number | null;
  updated_at: string;
}

export interface UserDevice {
  id: string;
  user_id: string;
  device_fingerprint: string;
  device_name: string;
  os_name: string;
  browser_name: string;
  approximate_location: string | null;
  is_revoked: boolean;
  last_active_at: string;
  logged_in_at: string;
}

export interface ContactRecord {
  owner_id: string;
  contact_user_id: string;
  is_favorite: boolean;
  nickname: string | null;
  created_at: string;
  profile?: Profile;
}

export interface BlockRecord {
  blocker_id: string;
  blocked_id: string;
  reason: string | null;
  created_at: string;
  profile?: Profile;
}

export interface BlockedUserRecord {
  blocked_id: string;
  username: string;
  display_name: string;
  reason: string | null;
  created_at: string;
}

export interface AuditLog {
  id: string;
  actor_id: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface ChatDashboardStats {
  unreadMessages: number;
  onlineContacts: number;
  upcomingParties: number;
  messageRequests: number;
  recentNotifications: number;
}

export type MessageType =
  | 'text'
  | 'photo'
  | 'video'
  | 'document'
  | 'file'
  | 'voice'
  | 'circular_video'
  | 'location'
  | 'poll'
  | 'system';

export type MediaCategory = 'photo' | 'video' | 'voice' | 'circular_video' | 'file' | 'document';

export interface MessageAttachment {
  id: string;
  message_id: string | null;
  channel_post_id: string | null;
  uploader_id: string;
  storage_bucket: string;
  storage_path: string;
  media_category: MediaCategory;
  mime_type: string;
  file_name: string;
  file_size_bytes: number;
  duration_seconds: number | null;
  quality_label: string | null;
  is_expired?: boolean;
  expired_at?: string | null;
  created_at: string;
  signed_url?: string | null;
}

export interface MessageReaction {
  id: string;
  message_id: string | null;
  channel_post_id: string | null;
  user_id: string;
  emoji: string;
  created_at: string;
}

export interface ChatMessage {
  id: string;
  conversation_id: string | null;
  group_id: string | null;
  discussion_thread_id: string | null;
  sender_id: string;
  type: MessageType;
  body: string;
  reply_to_id: string | null;
  forwarded_from_id: string | null;
  metadata: Record<string, unknown>;
  is_silent: boolean;
  is_pinned: boolean;
  is_edited: boolean;
  edited_at: string | null;
  scheduled_for: string | null;
  delivered_at: string | null;
  deleted_for_all: boolean;
  deleted_by_users: string[];
  created_at: string;
}

export interface DirectConversationSummary {
  conversation_id: string;
  last_message_at: string | null;
  last_message_id: string | null;
  last_message_preview: string;
  last_message_sender_id: string | null;
  created_at: string;
  my_last_read_at: string | null;
  my_is_muted: boolean;
  my_is_archived: boolean;
  unread_count: number;
  other_user_id: string;
  other_username: string;
  other_display_name: string;
  other_avatar_url: string | null;
  other_personal_status: string;
  other_is_online: boolean;
  other_last_seen_at: string | null;
  other_last_read_at: string | null;
  is_blocked: boolean;
}

export interface GroupRecord {
  id: string;
  name: string;
  description: string;
  avatar_url: string | null;
  visibility: CommunityVisibility;
  creator_id: string | null;
  welcome_message: string | null;
  rules: string | null;
  allow_member_messages: boolean;
  allow_media_sharing: boolean;
  allow_file_sharing: boolean;
  is_discussion_group: boolean;
  last_message_at: string | null;
  last_message_preview: string;
  last_message_sender_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface GroupMemberRecord {
  group_id: string;
  user_id: string;
  status: 'active' | 'pending' | 'banned';
  group_avatar_url: string | null;
  is_muted: boolean;
  joined_at: string;
  profile?: Profile;
  admin?: GroupAdminRecord | null;
}

export interface GroupAdminRecord {
  group_id: string;
  user_id: string;
  is_primary_manager: boolean;
  can_manage_members: boolean;
  can_manage_messages: boolean;
  can_manage_info: boolean;
  can_manage_links: boolean;
  can_promote_admins: boolean;
  created_at: string;
}

export interface GroupInviteLink {
  id: string;
  group_id: string;
  created_by: string | null;
  token: string;
  max_uses: number | null;
  use_count: number;
  expires_at: string | null;
  is_revoked: boolean;
  created_at: string;
}

export interface ChannelPermissions {
  can_post: boolean;
  can_edit: boolean;
  can_delete: boolean;
  can_manage_discussions: boolean;
  can_manage_admins: boolean;
}

export interface ChannelRecord {
  id: string;
  name: string;
  handle: string | null;
  description: string;
  avatar_url: string | null;
  visibility: CommunityVisibility;
  creator_id: string | null;
  linked_discussion_group_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChannelMemberRecord {
  channel_id: string;
  user_id: string;
  is_admin: boolean;
  permissions: ChannelPermissions;
  is_muted: boolean;
  joined_at: string;
  profile?: Profile;
}

export interface ChannelInviteLink {
  id: string;
  channel_id: string;
  created_by: string | null;
  token: string;
  max_uses: number | null;
  use_count: number;
  expires_at: string | null;
  is_revoked: boolean;
  created_at: string;
}

export interface ChannelPost {
  id: string;
  channel_id: string;
  author_id: string | null;
  post_type: MessageType;
  body: string;
  poll_data: Record<string, unknown> | null;
  view_count: number;
  is_pinned: boolean;
  is_archived: boolean;
  comments_enabled: boolean;
  scheduled_for: string | null;
  published_at: string;
  created_at: string;
  updated_at: string;
}

export interface DiscussionGroup {
  id: string;
  channel_id: string;
  group_id: string;
  created_at: string;
}

export interface DiscussionThread {
  id: string;
  post_id: string;
  discussion_group_id: string;
  is_locked: boolean;
  created_at: string;
}

export interface PartyProposal {
  id: string;
  creator_id: string | null;
  name: string;
  party_date: string;
  start_time: string;
  location: string;
  map_link: string | null;
  estimated_cost_per_person: number;
  currency: string;
  party_type: string;
  program: string;
  description: string;
  poster_url: string | null;
  status: PartyStatus;
  voting_deadline: string | null;
  created_at: string;
  updated_at: string;
}

export interface PartyVote {
  id: string;
  party_id: string;
  user_id: string;
  vote_scope: 'approval' | 'time_location' | 'best_party';
  approve: boolean;
  preferred_option: string | null;
  created_at: string;
}

export interface PartyRsvp {
  party_id: string;
  user_id: string;
  status: PartyRsvpStatus;
  reason: string | null;
  estimated_arrival_time: string | null;
  attended: boolean | null;
  updated_at: string;
  profile?: Profile;
}

export interface PartyExpense {
  id: string;
  party_id: string;
  creator_id: string | null;
  payer_id: string | null;
  name: string;
  amount: number;
  currency: string;
  category: string;
  split_mode: ExpenseSplitMode;
  is_confirmed: boolean;
  confirmed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PartyExpenseShare {
  expense_id: string;
  user_id: string;
  amount_owed: number;
  amount_paid: number;
  is_settled: boolean;
}

export interface PartyMemory {
  id: string;
  party_id: string;
  author_id: string;
  activities: string;
  description: string;
  notes: string;
  best_memory: string;
  event_review: string;
  rating: number | null;
  created_at: string;
  updated_at: string;
}

export interface PartyMedia {
  id: string;
  party_id: string;
  uploader_id: string;
  storage_path: string;
  media_type: 'photo' | 'video';
  caption: string | null;
  file_size_bytes: number;
  is_expired?: boolean;
  expired_at?: string | null;
  created_at: string;
  signed_url?: string | null;
}

export type NotificationCategory =
  | 'private_message'
  | 'group_message'
  | 'channel_post'
  | 'mention'
  | 'reply'
  | 'message_request'
  | 'party_invitation'
  | 'party_change'
  | 'birthday'
  | 'announcement';

export interface NotificationRecord {
  id: string;
  user_id: string;
  category: NotificationCategory;
  title: string;
  body: string;
  link_path: string | null;
  is_read: boolean;
  created_at: string;
}

export interface StaffUserRecord {
  user_id: string;
  username: string;
  display_name: string;
  role: AppRole;
  is_online: boolean;
  last_seen_at: string | null;
  is_suspended: boolean;
  restriction_reason: string | null;
  created_at: string;
}

export interface ReportRecord {
  id: string;
  reporter_id: string;
  target_type: 'user' | 'message' | 'group' | 'channel' | 'party' | 'bug' | 'suggestion';
  target_id: string | null;
  reason: string;
  details: string;
  status: ReportStatus;
  reviewed_by: string | null;
  resolution_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface UnifiedSearchResults {
  users: Profile[];
  contacts: ContactRecord[];
  conversations: DirectConversationSummary[];
  messages: ChatMessage[];
  groups: GroupRecord[];
  channels: ChannelRecord[];
  channelPosts: ChannelPost[];
}
