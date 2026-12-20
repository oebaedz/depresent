import { InvitationLetterDraft, InvitationRecipientMode, Meeting, Teacher } from '../types';
import { getSupabase } from './supabase';

const KEY_LETTER_DRAFTS = 'smp_invitation_letter_drafts_v1';
const KEY_LETTER_DEFAULT_TEMPLATE = 'smp_invitation_letter_default_v1';

export const LETTER_BODY_FONT =
  "'Book Antiqua', 'Palatino Linotype', Palatino, 'Gentium Book Plus', Georgia, serif";

export interface InvitationLetterTemplateDefaults {
  subject_text: string;
  opening_greeting: string;
  opening_paragraph: string;
  invitation_lead_paragraph: string;
  time_display_mode: 'until_finish' | 'range';
  sunday_label: 'AHAD' | 'MINGGU';
  closing_paragraph: string;
  closing_greeting: string;
  default_footnote_note: string;
}

export const DEFAULT_INVITATION_LETTER_TEMPLATE: InvitationLetterTemplateDefaults = {
  subject_text: 'UNDANGAN',
  opening_greeting: "Assalamu'alaikum Wr. Wb.",
  opening_paragraph:
    "Salam silaturrahim kami sampaikan, semoga Bapak/Ibu Dewan Guru senantiasa berada dalam keadaan sehat wal 'afiyat serta selalu mendapat kemudahan dari Allah SWT dalam menjalankan tugas mulia mendidik para siswa. Amin.",
  invitation_lead_paragraph:
    'Dalam rangka meningkatkan kualitas pelaksanaan Kegiatan Belajar Mengajar (KBM) dan koordinasi kedinasan sekolah, bersama ini kami mengundang Bapak/Ibu Dewan Guru untuk hadir pada musyawarah yang insya Allah akan dilaksanakan pada:',
  time_display_mode: 'until_finish',
  sunday_label: 'AHAD',
  closing_paragraph:
    'Demikian surat undangan ini kami buat, atas perhatian dan kehadirannya kami sampaikan terima kasih.',
  closing_greeting: "Wassalamu'alaikum Wr. Wb.",
  default_footnote_note: '',
};

export function getRomanMonth(monthIndex: number): string {
  const romanMonths = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  return romanMonths[monthIndex] || 'I';
}

export function getDefaultLetterNumber(dateString?: string): string {
  let dateObj = new Date();
  if (dateString) {
    const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString.trim());
    if (ymdMatch) {
      dateObj = new Date(Number(ymdMatch[1]), Number(ymdMatch[2]) - 1, Number(ymdMatch[3]));
    } else {
      const parsed = new Date(dateString);
      if (!isNaN(parsed.getTime())) {
        dateObj = parsed;
      }
    }
  }
  const romanMonth = getRomanMonth(dateObj.getMonth());
  const year = dateObj.getFullYear();
  return `???/SMP.DWK/A-01/${romanMonth}/${year}`;
}

export function formatIndonesianDay(dateStr?: string, sundayLabel: 'AHAD' | 'MINGGU' = 'AHAD'): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '-';
  const days = [sundayLabel, 'SENIN', 'SELASA', 'RABU', 'KAMIS', 'JUMAT', 'SABTU'];
  return days[d.getDay()] || '-';
}

export function formatIndonesianDateLong(dateStr?: string): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

export function inferCollectiveRecipientLabel(
  meeting: Meeting | undefined,
  meetingTeachers: Teacher[],
  allTeachers: Teacher[]
): string {
  const activeAll = allTeachers.filter((t) => t.is_active);
  if (!meeting || meeting.target_type !== 'custom' || meetingTeachers.length >= activeAll.length) {
    return 'Seluruh Dewan Guru';
  }
  const uniqueGroups = Array.from(
    new Set(meetingTeachers.map((t) => t.teacher_group).filter((g): g is string => Boolean(g)))
  );
  if (uniqueGroups.length === 1) {
    return `Seluruh ${uniqueGroups[0]}`;
  }
  return 'Seluruh Dewan Guru';
}

export function inferRecipientMode(
  meeting: Meeting | undefined,
  meetingTeachers: Teacher[],
  allTeachers: Teacher[]
): InvitationRecipientMode {
  if (!meeting) return 'collective';
  if (meeting.target_type === 'custom' && Array.isArray(meeting.invited_teacher_ids) && meeting.invited_teacher_ids.length > 0) {
    const activeAll = allTeachers.filter((t) => t.is_active);
    if (meetingTeachers.length < activeAll.length) {
      return 'attached';
    }
  }
  return 'collective';
}

export function getDefaultInvitationLetterTemplate(): InvitationLetterTemplateDefaults {
  if (typeof window === 'undefined') return DEFAULT_INVITATION_LETTER_TEMPLATE;
  try {
    const raw = localStorage.getItem(KEY_LETTER_DEFAULT_TEMPLATE);
    if (raw) {
      return { ...DEFAULT_INVITATION_LETTER_TEMPLATE, ...JSON.parse(raw) };
    }
  } catch {
    // ignore parse failure
  }
  return DEFAULT_INVITATION_LETTER_TEMPLATE;
}

export async function fetchDefaultInvitationLetterTemplateFromDb(): Promise<InvitationLetterTemplateDefaults> {
  const local = getDefaultInvitationLetterTemplate();
  const supabase = getSupabase();
  if (!supabase) return local;
  try {
    const { data, error } = await supabase
      .from('smp_message_templates')
      .select('template_content')
      .eq('id', '__invitation_letter_default_v1')
      .maybeSingle();
    if (!error && data?.template_content) {
      const parsed = JSON.parse(data.template_content);
      const merged = { ...DEFAULT_INVITATION_LETTER_TEMPLATE, ...parsed };
      if (typeof window !== 'undefined') {
        localStorage.setItem(KEY_LETTER_DEFAULT_TEMPLATE, JSON.stringify(merged));
      }
      return merged;
    }
  } catch {
    // ignore remote error
  }
  return local;
}

export async function saveDefaultInvitationLetterTemplate(
  tpl: InvitationLetterTemplateDefaults
): Promise<{ success: boolean }> {
  const clean = { ...DEFAULT_INVITATION_LETTER_TEMPLATE, ...tpl };
  if (typeof window !== 'undefined') {
    localStorage.setItem(KEY_LETTER_DEFAULT_TEMPLATE, JSON.stringify(clean));
  }
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { error } = await supabase.from('smp_message_templates').upsert({
        id: '__invitation_letter_default_v1',
        title: 'Template Default Surat Undangan Resmi',
        template_content: JSON.stringify(clean),
        variables: [],
        updated_at: new Date().toISOString(),
      });
      if (!error) return { success: true };
    } catch {
      // ignore error
    }
  }
  return { success: false };
}

function getCachedLetterDraftsMap(): Record<string, InvitationLetterDraft> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(KEY_LETTER_DRAFTS);
    if (raw) return JSON.parse(raw) || {};
  } catch {
    // ignore
  }
  return {};
}

export function hasCachedInvitationLetterDraft(meetingId: string): boolean {
  const map = getCachedLetterDraftsMap();
  return Boolean(map[meetingId]);
}

export function buildDefaultDraftForMeeting(
  meeting: Meeting,
  meetingTeachers: Teacher[],
  allTeachers: Teacher[],
  dispatchDate?: string
): InvitationLetterDraft {
  const defaults = getDefaultInvitationLetterTemplate();
  const recipientMode = inferRecipientMode(meeting, meetingTeachers, allTeachers);
  const collectiveLabel = inferCollectiveRecipientLabel(meeting, meetingTeachers, allTeachers);
  const activeLetterNum =
    meeting.letter_number && meeting.letter_number !== '-'
      ? meeting.letter_number
      : getDefaultLetterNumber(meeting.letter_date || meeting.meeting_date || dispatchDate);
  const activeLetterDate =
    meeting.letter_date?.trim() ||
    dispatchDate ||
    new Date().toISOString().split('T')[0];

  return {
    meeting_id: meeting.id,
    letter_number: activeLetterNum,
    dispatch_date: activeLetterDate,
    recipient_mode: recipientMode,
    collective_recipient_label: collectiveLabel,
    attached_recipient_label: 'Dewan Guru Terlampir',
    attachment_text: recipientMode === 'attached' ? '1 (Satu) Lembar' : '-----0-----',
    subject_text: defaults.subject_text,
    opening_greeting: defaults.opening_greeting,
    opening_paragraph: defaults.opening_paragraph,
    invitation_lead_paragraph: defaults.invitation_lead_paragraph,
    time_display_mode: defaults.time_display_mode,
    sunday_label: defaults.sunday_label,
    closing_paragraph: defaults.closing_paragraph,
    closing_greeting: defaults.closing_greeting,
    footnote_note: meeting.notes?.trim() || defaults.default_footnote_note || '',
  };
}

export function getCachedInvitationLetterDraft(
  meeting: Meeting,
  meetingTeachers: Teacher[],
  allTeachers: Teacher[],
  dispatchDate?: string
): InvitationLetterDraft {
  const base = buildDefaultDraftForMeeting(meeting, meetingTeachers, allTeachers, dispatchDate);
  const map = getCachedLetterDraftsMap();
  const saved = map[meeting.id];
  if (!saved) return base;
  return {
    ...base,
    ...saved,
    letter_number:
      meeting.letter_number && meeting.letter_number !== '-'
        ? meeting.letter_number
        : saved.letter_number || base.letter_number,
    dispatch_date:
      meeting.letter_date?.trim() || saved.dispatch_date || base.dispatch_date,
  };
}

export async function fetchInvitationLetterDraftFromDb(
  meeting: Meeting,
  meetingTeachers: Teacher[],
  allTeachers: Teacher[],
  dispatchDate?: string
): Promise<InvitationLetterDraft> {
  const local = getCachedInvitationLetterDraft(meeting, meetingTeachers, allTeachers, dispatchDate);
  const supabase = getSupabase();
  if (!supabase) return local;

  try {
    const { data, error } = await supabase
      .from('smp_message_templates')
      .select('template_content')
      .eq('id', `__letter_draft_${meeting.id}`)
      .maybeSingle();

    if (!error && data?.template_content) {
      const parsed = JSON.parse(data.template_content);
      const merged: InvitationLetterDraft = {
        ...local,
        ...parsed,
        letter_number:
          meeting.letter_number && meeting.letter_number !== '-'
            ? meeting.letter_number
            : parsed.letter_number || local.letter_number,
        dispatch_date:
          meeting.letter_date?.trim() || parsed.dispatch_date || local.dispatch_date,
      };
      const map = getCachedLetterDraftsMap();
      map[meeting.id] = merged;
      if (typeof window !== 'undefined') {
        localStorage.setItem(KEY_LETTER_DRAFTS, JSON.stringify(map));
      }
      return merged;
    }
  } catch {
    // ignore remote fallback error
  }
  return local;
}

export async function saveInvitationLetterDraft(draft: InvitationLetterDraft): Promise<InvitationLetterDraft> {
  const cleanDraft: InvitationLetterDraft = {
    ...draft,
    updated_at: new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    const map = getCachedLetterDraftsMap();
    map[draft.meeting_id] = cleanDraft;
    localStorage.setItem(KEY_LETTER_DRAFTS, JSON.stringify(map));
  }

  const supabase = getSupabase();
  if (supabase) {
    try {
      await supabase.from('smp_message_templates').upsert({
        id: `__letter_draft_${draft.meeting_id}`,
        title: `Draft Surat Undangan (${draft.meeting_id})`,
        template_content: JSON.stringify(cleanDraft),
        variables: [],
        updated_at: cleanDraft.updated_at,
      });
    } catch {
      // ignore error
    }
  }

  return cleanDraft;
}
