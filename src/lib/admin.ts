import { supabase } from './supabase';
import type { AppRole, AuditLog, ReportRecord, ReportStatus, StaffUserRecord } from '../types/database';

export async function fetchStaffUsers(): Promise<StaffUserRecord[]> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('staff_list_users');
  if (error) throw new Error(error.message);
  return (data ?? []) as StaffUserRecord[];
}

export async function setUserRole(targetUserId: string, newRole: Exclude<AppRole, 'owner'>): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.rpc('owner_set_user_role', {
    p_target_user_id: targetUserId,
    p_new_role: newRole,
  });
  if (error) throw new Error(error.message);
}

export async function setUserRestriction(
  targetUserId: string,
  isSuspended: boolean,
  reason?: string,
): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.rpc('staff_set_user_restriction', {
    p_target_user_id: targetUserId,
    p_is_suspended: isSuspended,
    p_reason: reason?.trim() || null,
  });
  if (error) throw new Error(error.message);
}

export async function fetchStaffReports(): Promise<ReportRecord[]> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase
    .from('reports')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []) as ReportRecord[];
}

export async function updateReportDecision(
  reportId: string,
  status: ReportStatus,
  resolutionNotes?: string,
): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.rpc('staff_update_report', {
    p_report_id: reportId,
    p_status: status,
    p_resolution_notes: resolutionNotes?.trim() || null,
  });
  if (error) throw new Error(error.message);
}

export async function sendBroadcastAnnouncement(title: string, body: string): Promise<number> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase.rpc('send_staff_announcement', {
    p_title: title.trim(),
    p_body: body.trim(),
  });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

export async function fetchAuditLogs(): Promise<AuditLog[]> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase
    .from('audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(60);
  if (error) throw new Error(error.message);
  return (data ?? []) as AuditLog[];
}

export async function submitReport(params: {
  reporterId: string;
  targetType: ReportRecord['target_type'];
  targetId?: string | null;
  reason: string;
  details?: string;
}): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const cleanReason = params.reason.trim();
  if (!cleanReason) throw new Error('Report reason is required.');
  const { error } = await supabase.from('reports').insert({
    reporter_id: params.reporterId,
    target_type: params.targetType,
    target_id: params.targetId ?? null,
    reason: cleanReason.slice(0, 200),
    details: (params.details ?? '').trim().slice(0, 2000),
  });
  if (error) throw new Error(error.message);
}
