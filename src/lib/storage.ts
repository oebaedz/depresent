import { Attendance, AttendanceMethod, AttendanceStatus, AutoReminderConfig, DocumentSignature, DocumentType, Invitation, Meeting, RsvpStatus, SchoolProfile, SignerRole, Teacher, WahaGroup } from '../types';
import { INITIAL_ATTENDANCES, INITIAL_MEETINGS, INITIAL_SCHOOL_PROFILE, INITIAL_TEACHERS } from './demoData';
import { getSupabase } from './supabase';
import { generateUUID, isValidUUID } from './uuid';
import { getTeacherGroup, sortTeachersStructuralFirst } from './teacherGroups';

const KEY_PROFILE = 'smp_school_profile_v3';
const KEY_TEACHERS = 'smp_teachers_v3';
const KEY_MEETINGS = 'smp_meetings_v3';
const KEY_ATTENDANCES = 'smp_attendances_v3';
const KEY_INVITATIONS = 'smp_invitations_v1';
const KEY_SIGNATURES = 'smp_document_signatures_v1';

// Helper to ensure all IDs in an array of records are valid UUIDs
function ensureValidUUIDs<T extends { id: string }>(records: T[]): T[] {
  return records.map((item) => ({
    ...item,
    id: isValidUUID(item.id) ? item.id : generateUUID(),
  }));
}

// Initialise local storage and purge any old demo data
export function initLocalStorage() {
  if (typeof window === 'undefined') return;

  try {
    // Purge legacy demo profile
    const rawProfile = localStorage.getItem(KEY_PROFILE);
    if (rawProfile && (rawProfile.includes('SMP HARAPAN BANGSA') || rawProfile.includes('YAYASAN PENDIDIKAN HARAPAN BANGSA'))) {
      localStorage.removeItem(KEY_PROFILE);
    }
    // Purge legacy demo teachers
    const rawTeachers = localStorage.getItem(KEY_TEACHERS);
    if (rawTeachers && (rawTeachers.includes('Bambang Sudarsono') || rawTeachers.includes('Ahmad Fauzi') || rawTeachers.includes('Hendra Gunawan'))) {
      localStorage.removeItem(KEY_TEACHERS);
    }
    // Purge legacy demo meetings
    const rawMeetings = localStorage.getItem(KEY_MEETINGS);
    if (rawMeetings && (rawMeetings.includes('Rapat Koordinasi Dewan Guru') || rawMeetings.includes('Kurikulum Merdeka Sekolah Yayasan') || rawMeetings.includes('PORSENI'))) {
      localStorage.removeItem(KEY_MEETINGS);
    }
  } catch (e) {
    console.warn('Error purging legacy demo data:', e);
  }

  if (!localStorage.getItem(KEY_PROFILE)) {
    localStorage.setItem(KEY_PROFILE, JSON.stringify(INITIAL_SCHOOL_PROFILE));
  }
  if (!localStorage.getItem(KEY_TEACHERS)) {
    localStorage.setItem(KEY_TEACHERS, JSON.stringify([]));
  }
  if (!localStorage.getItem(KEY_MEETINGS)) {
    localStorage.setItem(KEY_MEETINGS, JSON.stringify([]));
  }
  if (!localStorage.getItem(KEY_ATTENDANCES)) {
    localStorage.setItem(KEY_ATTENDANCES, JSON.stringify([]));
  }
  if (!localStorage.getItem(KEY_INVITATIONS)) {
    localStorage.setItem(KEY_INVITATIONS, JSON.stringify([]));
  }
}

// ---------------------------------------------------------------------------
// SYNCHRONOUS GETTERS (0ms Local-First State Initialization)
// ---------------------------------------------------------------------------
export function getCachedProfile(): SchoolProfile {
  if (typeof window === 'undefined') return INITIAL_SCHOOL_PROFILE;
  try {
    const stored = localStorage.getItem(KEY_PROFILE);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (parsed.school_name === 'SMP HARAPAN BANGSA') {
        parsed.school_name = '';
        parsed.foundation_name = '';
      }
      return { ...INITIAL_SCHOOL_PROFILE, ...parsed };
    }
  } catch {
    // fallback
  }
  return INITIAL_SCHOOL_PROFILE;
}

export function getCachedTeachers(): Teacher[] {
  if (typeof window === 'undefined') return [];
  try {
    const stored = localStorage.getItem(KEY_TEACHERS);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed) && parsed.length > 0) {
        // filter out legacy demo data
        const clean = parsed.filter(
          (t: Teacher) =>
            !t.name?.includes('Bambang Sudarsono') &&
            !t.name?.includes('Ahmad Fauzi') &&
            !t.name?.includes('Hendra Gunawan')
        );
        const enriched = clean.map((t: Teacher) => ({
          ...t,
          teacher_group: t.teacher_group || getTeacherGroup(t),
        }));
        return sortTeachersStructuralFirst(ensureValidUUIDs(enriched));
      }
    }
  } catch {
    // fallback
  }
  return [];
}

export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function extractTagBlocks<T = unknown>(
  text: string,
  tagPrefix: string
): { values: T[]; cleanedText: string } {
  if (!text || !text.includes(tagPrefix)) {
    return { values: [], cleanedText: text || '' };
  }

  const values: T[] = [];
  let result = text;
  let guard = 0;

  while (guard < 20) {
    guard++;
    const idx = result.indexOf(tagPrefix);
    if (idx === -1) break;

    const payloadStart = idx + tagPrefix.length;
    let cursor = payloadStart;
    let depth = 0;
    let inString = false;
    let escaped = false;
    let started = false;
    let jsonEnd = -1;

    while (cursor < result.length) {
      const ch = result[cursor];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
      } else {
        if (ch === '"') {
          inString = true;
        } else if (ch === '[' || ch === '{') {
          depth++;
          started = true;
        } else if (ch === ']' || ch === '}') {
          depth--;
          if (started && depth === 0) {
            jsonEnd = cursor + 1;
            break;
          }
        }
      }
      cursor++;
    }

    let removeEnd = result.length;
    if (jsonEnd !== -1) {
      const jsonStr = result.slice(payloadStart, jsonEnd);
      try {
        values.push(JSON.parse(jsonStr) as T);
      } catch {
        // ignore invalid JSON payload, still strip tag from user-visible notes
      }
      if (result[jsonEnd] === ']') {
        removeEnd = jsonEnd + 1;
      } else {
        removeEnd = jsonEnd;
      }
    } else {
      const nextNewline = result.indexOf('\n', payloadStart);
      removeEnd = nextNewline !== -1 ? nextNewline : result.length;
    }

    const before = result.slice(0, idx);
    const after = result.slice(removeEnd);
    result = `${before}${after}`;
  }

  return {
    values,
    cleanedText: result.replace(/\n{3,}/g, '\n\n').trim(),
  };
}

export function extractMeetingTagsFromNotes(rawNotes?: string): {
  cleanNotes: string;
  invitedIds?: string[];
  letterNumber?: string;
  letterDate?: string;
} {
  const step1 = extractTagBlocks<string[]>(rawNotes || '', '[ATTENDEES_SYNC:');
  const step2 = extractTagBlocks<{ letter_number?: string; letter_date?: string }>(
    step1.cleanedText,
    '[LETTER_META:'
  );

  const lastInvited = step1.values.length > 0 ? step1.values[step1.values.length - 1] : undefined;
  const lastMeta = step2.values.length > 0 ? step2.values[step2.values.length - 1] : undefined;

  return {
    cleanNotes: step2.cleanedText,
    invitedIds: Array.isArray(lastInvited) ? lastInvited : undefined,
    letterNumber: lastMeta?.letter_number ? String(lastMeta.letter_number) : undefined,
    letterDate: lastMeta?.letter_date ? String(lastMeta.letter_date) : undefined,
  };
}

export function getCachedMeetings(): Meeting[] {
  if (typeof window === 'undefined') return [];
  try {
    const stored = localStorage.getItem(KEY_MEETINGS);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const clean = parsed
          .filter(
            (m: Meeting) =>
              !m.title?.includes('Rapat Koordinasi Dewan Guru') &&
              !m.title?.includes('Kurikulum Merdeka Sekolah Yayasan') &&
              !m.title?.includes('PORSENI')
          )
          .map((m: Meeting) => {
            const parsedTags = extractMeetingTagsFromNotes(m.notes);
            const resolvedInvited =
              Array.isArray(m.invited_teacher_ids) && m.invited_teacher_ids.length > 0
                ? m.invited_teacher_ids
                : parsedTags.invitedIds;
            return {
              ...m,
              notes: parsedTags.cleanNotes,
              invited_teacher_ids: m.target_type === 'all' ? [] : resolvedInvited,
              letter_number:
                m.letter_number && m.letter_number !== '-'
                  ? m.letter_number
                  : parsedTags.letterNumber || m.letter_number || '-',
              letter_date: m.letter_date || parsedTags.letterDate,
            };
          });
        return ensureValidUUIDs(clean);
      }
    }
  } catch {
    // fallback
  }
  return [];
}

export function getCachedAttendances(): Attendance[] {
  if (typeof window === 'undefined') return [];
  try {
    const stored = localStorage.getItem(KEY_ATTENDANCES);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch {
    // fallback
  }
  return [];
}

// ---------------------------------------------------------------------------
// 1. SCHOOL PROFILE
// ---------------------------------------------------------------------------
export async function fetchSchoolProfile(): Promise<SchoolProfile> {
  initLocalStorage();
  const supabase = getSupabase();

  if (supabase) {
    try {
      const { data, error } = await supabase.from('smp_school_profile').select('*').limit(1);
      if (!error && data && data.length > 0) {
        const row = data[0];
        let dbWahaGroups: WahaGroup[] | undefined = Array.isArray(row.waha_groups) ? row.waha_groups : undefined;
        let dbAutoReminder: AutoReminderConfig | undefined =
          row.auto_reminder_config && typeof row.auto_reminder_config === 'object' && 'enabled' in row.auto_reminder_config
            ? row.auto_reminder_config
            : undefined;

        // Fallback lookup in smp_message_templates if columns waha_groups / auto_reminder_config haven't been added yet
        if (!dbWahaGroups || !dbAutoReminder) {
          try {
            const { data: cfgRows } = await supabase
              .from('smp_message_templates')
              .select('id, template_content')
              .in('id', ['__waha_groups_v1', '__auto_reminder_v1']);
            if (Array.isArray(cfgRows)) {
              for (const r of cfgRows) {
                if (r.id === '__waha_groups_v1' && !dbWahaGroups && r.template_content) {
                  const parsed = JSON.parse(r.template_content);
                  if (Array.isArray(parsed)) dbWahaGroups = parsed;
                }
                if (r.id === '__auto_reminder_v1' && !dbAutoReminder && r.template_content) {
                  const parsed = JSON.parse(r.template_content);
                  if (parsed && typeof parsed === 'object') dbAutoReminder = parsed;
                }
              }
            }
          } catch {
            // ignore fallback read error
          }
        }

        const mapped: SchoolProfile = {
          ...INITIAL_SCHOOL_PROFILE,
          ...row,
          foundation_name: row.foundation_name || INITIAL_SCHOOL_PROFILE.foundation_name,
          headmaster_niy: row.headmaster_niy || row.headmaster_nip || INITIAL_SCHOOL_PROFILE.headmaster_niy,
          headmaster_phone: row.headmaster_phone !== undefined ? row.headmaster_phone : (row.phone || INITIAL_SCHOOL_PROFILE.headmaster_phone),
          admin_staff_name: row.admin_staff_name || INITIAL_SCHOOL_PROFILE.admin_staff_name,
          admin_staff_niy: row.admin_staff_niy || INITIAL_SCHOOL_PROFILE.admin_staff_niy,
          admin_staff_phone: row.admin_staff_phone || INITIAL_SCHOOL_PROFILE.admin_staff_phone,
          admin_pin: row.admin_pin || INITIAL_SCHOOL_PROFILE.admin_pin || '1234',
          meeting_rooms: Array.isArray(row.meeting_rooms) ? row.meeting_rooms : undefined,
          meeting_categories: Array.isArray(row.meeting_categories) ? row.meeting_categories : undefined,
          waha_groups: dbWahaGroups,
          auto_reminder_config: dbAutoReminder,
        };
        localStorage.setItem(KEY_PROFILE, JSON.stringify(mapped));
        if (mapped.admin_pin) {
          localStorage.setItem('smp_admin_pin', mapped.admin_pin);
        }
        if (Array.isArray(row.meeting_rooms) && row.meeting_rooms.length > 0 && typeof window !== 'undefined') {
          const cleanRooms = Array.from(new Set(row.meeting_rooms.map((r: string) => String(r).trim()).filter(Boolean)));
          if (cleanRooms.length > 0) {
            localStorage.setItem(KEY_MEETING_ROOMS, JSON.stringify(cleanRooms));
            window.dispatchEvent(new CustomEvent('smp_meeting_rooms_updated', { detail: cleanRooms }));
          }
        }
        if (Array.isArray(row.meeting_categories) && row.meeting_categories.length > 0 && typeof window !== 'undefined') {
          const cleanCategories = Array.from(new Set(row.meeting_categories.map((c: string) => String(c).trim()).filter(Boolean)));
          if (cleanCategories.length > 0) {
            localStorage.setItem(KEY_MEETING_CATEGORIES, JSON.stringify(cleanCategories));
            window.dispatchEvent(new CustomEvent('smp_categories_updated', { detail: cleanCategories }));
          }
        }
        if (Array.isArray(dbWahaGroups) && dbWahaGroups.length > 0 && typeof window !== 'undefined') {
          localStorage.setItem(KEY_WAHA_GROUPS, JSON.stringify(dbWahaGroups));
          window.dispatchEvent(new CustomEvent('smp_waha_groups_updated', { detail: dbWahaGroups }));
        }
        if (dbAutoReminder && typeof window !== 'undefined') {
          const mergedReminder = { ...DEFAULT_AUTO_REMINDER_CONFIG, ...dbAutoReminder };
          localStorage.setItem(KEY_AUTO_REMINDER, JSON.stringify(mergedReminder));
          window.dispatchEvent(new CustomEvent('smp_auto_reminder_updated', { detail: mergedReminder }));
        }
        return mapped;
      }
    } catch (e) {
      console.warn('Fallback to local storage for school profile:', e);
    }
  }

  return getCachedProfile();
}

export async function saveSchoolProfile(profile: SchoolProfile): Promise<SchoolProfile> {
  const currentPin = profile.admin_pin || (typeof window !== 'undefined' ? localStorage.getItem('smp_admin_pin') : undefined) || '1234';
  const cleanProfile: SchoolProfile = {
    ...profile,
    id: isValidUUID(profile.id) ? profile.id : generateUUID(),
    admin_pin: currentPin,
  };
  // Instant local-first persist
  localStorage.setItem(KEY_PROFILE, JSON.stringify(cleanProfile));
  if (typeof window !== 'undefined') {
    localStorage.setItem('smp_admin_pin', currentPin);
    if (Array.isArray(cleanProfile.waha_groups)) {
      localStorage.setItem(KEY_WAHA_GROUPS, JSON.stringify(cleanProfile.waha_groups));
      window.dispatchEvent(new CustomEvent('smp_waha_groups_updated', { detail: cleanProfile.waha_groups }));
    }
    if (cleanProfile.auto_reminder_config) {
      localStorage.setItem(KEY_AUTO_REMINDER, JSON.stringify(cleanProfile.auto_reminder_config));
      window.dispatchEvent(new CustomEvent('smp_auto_reminder_updated', { detail: cleanProfile.auto_reminder_config }));
    }
  }

  const supabase = getSupabase();
  if (supabase) {
    const payload = {
      ...cleanProfile,
      headmaster_nip: cleanProfile.headmaster_niy, // compatibility
    };
    (async () => {
      try {
        const { error } = await supabase.from('smp_school_profile').upsert(payload);
        if (error) {
          if (
            error.message?.includes('headmaster_phone') ||
            error.message?.includes('admin_staff') ||
            error.message?.includes('meeting_rooms') ||
            error.message?.includes('meeting_categories') ||
            error.message?.includes('waha_groups') ||
            error.message?.includes('auto_reminder_config') ||
            error.code === 'PGRST204'
          ) {
            const fallback: Record<string, any> = { ...payload };
            delete fallback.headmaster_phone;
            delete fallback.admin_staff_name;
            delete fallback.admin_staff_niy;
            delete fallback.admin_staff_phone;
            delete fallback.meeting_rooms;
            delete fallback.meeting_categories;
            delete fallback.waha_groups;
            delete fallback.auto_reminder_config;
            await supabase.from('smp_school_profile').upsert(fallback);
          } else {
            console.error('Error updating school profile in Supabase:', error.message);
          }
        }
      } catch (e) {
        console.warn('Could not sync school profile to Supabase:', e);
      }
    })();
  }
  return cleanProfile;
}

export async function updateAdminPinInDb(newPin: string): Promise<boolean> {
  const pin = newPin.trim();
  if (!pin) return false;

  if (typeof window !== 'undefined') {
    localStorage.setItem('smp_admin_pin', pin);
    const cached = getCachedProfile();
    const updated = { ...cached, admin_pin: pin };
    localStorage.setItem(KEY_PROFILE, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent('smp_pin_updated', { detail: pin }));
  }

  const supabase = getSupabase();
  if (supabase) {
    try {
      const cached = getCachedProfile();
      const { error } = await supabase
        .from('smp_school_profile')
        .update({ admin_pin: pin })
        .eq('id', cached.id);

      if (error) {
        // Fallback: update any row in smp_school_profile
        await supabase.from('smp_school_profile').update({ admin_pin: pin }).neq('school_name', '');
      }
      return true;
    } catch (e) {
      console.warn('Could not sync admin PIN update to Supabase:', e);
      return false;
    }
  }
  return true;
}

// Cache whether remote Supabase smp_teachers table contains teacher_group column
let isTeacherGroupColumnSupported: boolean | null = typeof window !== 'undefined'
  ? (localStorage.getItem('smp_has_teacher_group_col') === 'true'
      ? true
      : localStorage.getItem('smp_has_teacher_group_col') === 'false'
      ? false
      : null)
  : null;

function formatTeacherForSupabase(t: Partial<Teacher>): Record<string, any> {
  const payload: Record<string, any> = {
    id: t.id,
    ptk_id: t.ptk_id,
    niy: t.niy || t.nip || '-',
    nip: t.niy || t.nip || '-',
    name: t.name,
    phone_wa: t.phone_wa || '',
    rank_group: t.rank_group,
    role_title: t.role_title,
    avatar_url: t.avatar_url || '',
    is_active: t.is_active,
  };
  // Only include teacher_group if column is confirmed to exist on remote Supabase
  if (isTeacherGroupColumnSupported === true && t.teacher_group) {
    payload.teacher_group = t.teacher_group;
  }
  return payload;
}

// ---------------------------------------------------------------------------
// 2. TEACHERS
// ---------------------------------------------------------------------------
export async function fetchTeachers(): Promise<Teacher[]> {
  initLocalStorage();
  const supabase = getSupabase();

  if (supabase) {
    try {
      const { data, error } = await supabase.from('smp_teachers').select('*').order('name', { ascending: true });
      if (!error && Array.isArray(data)) {
        if (data.length > 0) {
          // Detect whether remote table has teacher_group column
          const hasCol = 'teacher_group' in data[0];
          isTeacherGroupColumnSupported = hasCol;
          if (typeof window !== 'undefined') {
            localStorage.setItem('smp_has_teacher_group_col', String(hasCol));
          }

          const mappedTeachers: Teacher[] = data.map((row) => {
            const rawTeacher = {
              id: row.id,
              ptk_id: row.ptk_id,
              niy: row.niy || row.nip || '-',
              nip: row.nip || row.niy || '-',
              name: row.name,
              phone_wa: row.phone_wa || '',
              rank_group: row.rank_group || 'Guru Tetap Yayasan (GTY)',
              role_title: row.role_title || 'Guru Mata Pelajaran',
              teacher_group: row.teacher_group || '',
              avatar_url: row.avatar_url || '',
              is_active: row.is_active !== false,
              created_at: row.created_at,
            };
            return {
              ...rawTeacher,
              teacher_group: rawTeacher.teacher_group || getTeacherGroup(rawTeacher),
            };
          });

          const sortedTeachers = sortTeachersStructuralFirst(mappedTeachers);
          localStorage.setItem(KEY_TEACHERS, JSON.stringify(sortedTeachers));
          return sortedTeachers;
        } else {
          // Table exists but is empty -> auto seed from local
          const localTeachers = getCachedTeachers();
          const dbPayload = localTeachers.map((t) => formatTeacherForSupabase(t));
          (async () => {
            try {
              const { error: seedErr } = await supabase.from('smp_teachers').upsert(dbPayload, { onConflict: 'ptk_id' });
              if (seedErr) {
                if (seedErr.message?.includes('teacher_group') || seedErr.code === 'PGRST204') {
                  isTeacherGroupColumnSupported = false;
                  if (typeof window !== 'undefined') localStorage.setItem('smp_has_teacher_group_col', 'false');
                  const fallbackPayload = dbPayload.map((p) => {
                    const copy = { ...p };
                    delete (copy as any).teacher_group;
                    return copy;
                  });
                  await supabase.from('smp_teachers').upsert(fallbackPayload, { onConflict: 'ptk_id' });
                }
              }
            } catch (e) {
              console.warn(e);
            }
          })();
          return localTeachers;
        }
      }
    } catch (e) {
      console.warn('Fallback to local storage for teachers:', e);
    }
  }

  return getCachedTeachers();
}

export async function saveTeacher(teacher: Teacher): Promise<Teacher> {
  const cleanId = isValidUUID(teacher.id) ? teacher.id : generateUUID();
  const inferredGroup = teacher.teacher_group || getTeacherGroup(teacher);
  const cleanTeacher: Teacher = {
    ...teacher,
    id: cleanId,
    niy: teacher.niy || teacher.nip || '-',
    nip: teacher.niy || teacher.nip || '-',
    ptk_id: teacher.ptk_id.trim(),
    teacher_group: inferredGroup,
  };

  // Instant local-first optimistic update with structural-first sorting
  const teachers = getCachedTeachers();
  const index = teachers.findIndex((t) => t.id === cleanTeacher.id || t.ptk_id === cleanTeacher.ptk_id);
  let updated: Teacher[];
  if (index >= 0) {
    updated = [...teachers];
    updated[index] = cleanTeacher;
  } else {
    updated = [cleanTeacher, ...teachers];
  }
  const sorted = sortTeachersStructuralFirst(updated);
  localStorage.setItem(KEY_TEACHERS, JSON.stringify(sorted));

  const supabase = getSupabase();
  if (supabase) {
    const dbPayload = formatTeacherForSupabase(cleanTeacher);

    (async () => {
      try {
        const { error } = await supabase.from('smp_teachers').upsert(dbPayload, { onConflict: 'ptk_id' });
        if (error) {
          if (error.message?.includes('teacher_group') || error.code === 'PGRST204') {
            isTeacherGroupColumnSupported = false;
            if (typeof window !== 'undefined') localStorage.setItem('smp_has_teacher_group_col', 'false');
            const fallbackPayload = { ...dbPayload };
            delete fallbackPayload.teacher_group;
            await supabase.from('smp_teachers').upsert(fallbackPayload, { onConflict: 'ptk_id' });
          } else {
            console.error('Gagal simpan guru ke Supabase:', error.message);
          }
        }
      } catch (e) {
        console.warn('Could not sync teacher to Supabase:', e);
      }
    })();
  }
  return cleanTeacher;
}

export async function deleteTeacher(id: string): Promise<void> {
  // 1. Instant local update
  const teachers = getCachedTeachers();
  const updated = teachers.filter((t) => t.id !== id);
  localStorage.setItem(KEY_TEACHERS, JSON.stringify(sortTeachersStructuralFirst(updated)));

  const attendances = getCachedAttendances();
  const updatedAtt = attendances.filter((a) => a.teacher_id !== id);
  localStorage.setItem(KEY_ATTENDANCES, JSON.stringify(updatedAtt));

  // 2. Background sync
  const supabase = getSupabase();
  if (supabase) {
    (async () => {
      try {
        await supabase.from('smp_attendances').delete().eq('teacher_id', id);
        await supabase.from('smp_teachers').delete().eq('id', id);
      } catch (e) {
        console.warn('Could not delete teacher in Supabase:', e);
      }
    })();
  }
}

export async function bulkImportTeachers(newTeachers: Omit<Teacher, 'id'>[]): Promise<number> {
  const currentTeachers = getCachedTeachers();
  const existingPtkMap = new Map<string, Teacher>();
  currentTeachers.forEach((t) => existingPtkMap.set(t.ptk_id.trim().toLowerCase(), t));

  const toSave: Teacher[] = [];
  let count = 0;

  for (const item of newTeachers) {
    const cleanPtk = item.ptk_id.trim();
    if (!cleanPtk) continue;

    const existing = existingPtkMap.get(cleanPtk.toLowerCase());
    const niyVal = item.niy || item.nip || '-';
    const draft = {
      ...item,
      id: existing && isValidUUID(existing.id) ? existing.id : generateUUID(),
      ptk_id: cleanPtk,
      niy: niyVal,
      nip: niyVal,
      name: item.name || 'Guru Baru',
      phone_wa: item.phone_wa || '',
      rank_group: item.rank_group || 'Guru Tetap Yayasan (GTY)',
      role_title: item.role_title || 'Guru Mata Pelajaran',
      avatar_url: item.avatar_url || '',
      is_active: true,
    };

    const teacherObj: Teacher = {
      ...draft,
      teacher_group: item.teacher_group || getTeacherGroup(draft as Teacher),
    };

    toSave.push(teacherObj);
    existingPtkMap.set(cleanPtk.toLowerCase(), teacherObj);
    count++;
  }

  const merged = sortTeachersStructuralFirst(Array.from(existingPtkMap.values()));
  localStorage.setItem(KEY_TEACHERS, JSON.stringify(merged));

  const supabase = getSupabase();
  if (supabase && toSave.length > 0) {
    const dbPayload: Record<string, any>[] = toSave.map((t) => formatTeacherForSupabase(t));
    (async () => {
      try {
        const { error: bulkErr } = await supabase.from('smp_teachers').upsert(dbPayload, { onConflict: 'ptk_id' });
        if (bulkErr && (bulkErr.message?.includes('teacher_group') || bulkErr.code === 'PGRST204')) {
          isTeacherGroupColumnSupported = false;
          if (typeof window !== 'undefined') localStorage.setItem('smp_has_teacher_group_col', 'false');
          const fallbackPayload = dbPayload.map((p) => {
            const copy = { ...p };
            delete copy.teacher_group;
            return copy;
          });
          await supabase.from('smp_teachers').upsert(fallbackPayload, { onConflict: 'ptk_id' });
        }
      } catch (e) {
        console.warn('Bulk import sync warning:', e);
      }
    })();
  }

  return count;
}

// ---------------------------------------------------------------------------
// 3. MEETINGS
// ---------------------------------------------------------------------------

/**
 * Mengurutkan rapat berdasarkan yang terdekat yang akan dilaksanakan:
 * 1. Rapat 'active' (sedang berlangsung) prioritas teratas.
 * 2. Rapat hari ini / masa depan (upcoming) diurutkan kronologis terdekat lebih dulu (ascending tanggal & waktu).
 * 3. Rapat masa lalu / telah selesai (completed) diurutkan mundur (descending).
 */
export function sortMeetingsClosestFirst(meetings: Meeting[]): Meeting[] {
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const currentTimeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  return [...meetings].sort((a, b) => {
    // 1. Rapat aktif selalu paling atas
    if (a.status === 'active' && b.status !== 'active') return -1;
    if (b.status === 'active' && a.status !== 'active') return 1;

    const aDateTime = `${a.meeting_date}T${a.start_time || '00:00'}`;
    const bDateTime = `${b.meeting_date}T${b.start_time || '00:00'}`;

    const aIsUpcoming = a.status !== 'completed' && (a.meeting_date > todayStr || (a.meeting_date === todayStr && (a.end_time || a.start_time || '23:59') >= currentTimeStr));
    const bIsUpcoming = b.status !== 'completed' && (b.meeting_date > todayStr || (b.meeting_date === todayStr && (b.end_time || b.start_time || '23:59') >= currentTimeStr));

    // Jika satu rapat mendatang dan satu rapat lewat/selesai
    if (aIsUpcoming && !bIsUpcoming) return -1;
    if (!aIsUpcoming && bIsUpcoming) return 1;

    // Jika keduanya mendatang: rapat terdekat yang akan dilaksanakan lebih dulu (ascending)
    if (aIsUpcoming && bIsUpcoming) {
      return aDateTime.localeCompare(bDateTime);
    }

    // Jika keduanya sudah selesai/lampau: urutkan dari yang paling baru selesai (descending)
    return bDateTime.localeCompare(aDateTime);
  });
}

function mapSupabaseMeetingRow(row: any): Meeting {
  let invitedIds: string[] | undefined = Array.isArray(row.invited_teacher_ids)
    ? row.invited_teacher_ids
    : typeof row.invited_teacher_ids === 'string' && row.invited_teacher_ids.startsWith('[')
    ? (() => {
        try {
          return JSON.parse(row.invited_teacher_ids);
        } catch {
          return undefined;
        }
      })()
    : undefined;

  const parsedTags = extractMeetingTagsFromNotes(row.notes || '');
  if ((!invitedIds || invitedIds.length === 0) && parsedTags.invitedIds) {
    invitedIds = parsedTags.invitedIds;
  }

  const resolvedTargetType: 'all' | 'custom' =
    row.target_type === 'custom' || row.target_type === 'all'
      ? row.target_type
      : invitedIds && invitedIds.length > 0
      ? 'custom'
      : 'all';

  return {
    id: row.id,
    title: row.title,
    category: row.category,
    meeting_date: row.meeting_date,
    start_time: (row.start_time || '08:00').slice(0, 5),
    end_time: (row.end_time || '11:00').slice(0, 5),
    room: row.room,
    leader_name: row.leader_name,
    leader_niy: row.leader_niy || '',
    secretary_name: row.secretary_name || '',
    secretary_niy: row.secretary_niy || '',
    tolerance_minutes: typeof row.tolerance_minutes === 'number' ? row.tolerance_minutes : 15,
    status: row.status || 'active',
    target_type: resolvedTargetType,
    invited_teacher_ids: resolvedTargetType === 'all' ? [] : invitedIds || [],
    letter_number:
      row.letter_number && row.letter_number !== '-'
        ? row.letter_number
        : parsedTags.letterNumber || '-',
    letter_date: row.letter_date || parsedTags.letterDate || undefined,
    notes: parsedTags.cleanNotes,
    is_locked: Boolean(row.is_locked),
    locked_at: row.locked_at || undefined,
    created_at: row.created_at,
  };
}

function extractMissingMeetingColumn(
  error: { code?: string; message?: string } | null | undefined,
  payload: Record<string, any>
): string | null {
  if (!error) return null;
  const msg = error.message || '';
  const isSchemaError =
    error.code === 'PGRST204' ||
    error.code === '42703' ||
    /schema cache/i.test(msg) ||
    /does not exist/i.test(msg);

  if (!isSchemaError) return null;

  const pgrstMatch = msg.match(/Could not find the '([^']+)' column/i);
  if (pgrstMatch && pgrstMatch[1] && pgrstMatch[1] in payload) {
    return pgrstMatch[1];
  }

  const pgMatch = msg.match(/column "([^"]+)"/i);
  if (pgMatch && pgMatch[1] && pgMatch[1] in payload) {
    return pgMatch[1];
  }

  const optionalCols = [
    'is_locked',
    'locked_at',
    'letter_date',
    'letter_number',
    'invited_teacher_ids',
    'target_type',
    'leader_niy',
    'secretary_name',
    'secretary_niy',
  ];
  for (const col of optionalCols) {
    if (col in payload && msg.includes(col)) {
      return col;
    }
  }
  return null;
}

async function upsertMeetingsWithSchemaFallback(
  supabase: NonNullable<ReturnType<typeof getSupabase>>,
  meetingsToUpsert: Meeting[]
): Promise<{ error: string | null }> {
  if (meetingsToUpsert.length === 0) return { error: null };

  const missingCols = new Set<string>();

  for (let attempt = 0; attempt < 10; attempt++) {
    const payloads = meetingsToUpsert.map((m) => {
      const baseNotes = extractMeetingTagsFromNotes(m.notes).cleanNotes;
      let extraNotes = baseNotes;

      if (
        missingCols.has('invited_teacher_ids') &&
        m.target_type === 'custom' &&
        m.invited_teacher_ids &&
        m.invited_teacher_ids.length > 0
      ) {
        extraNotes = `${extraNotes}\n[ATTENDEES_SYNC:${JSON.stringify(m.invited_teacher_ids)}]`.trim();
      }

      if (
        (missingCols.has('letter_number') || missingCols.has('letter_date')) &&
        (m.letter_date || (m.letter_number && m.letter_number !== '-'))
      ) {
        extraNotes = `${extraNotes}\n[LETTER_META:${JSON.stringify({
          letter_number: m.letter_number,
          letter_date: m.letter_date,
        })}]`.trim();
      }

      const payload: Record<string, any> = {
        ...m,
        notes: extraNotes,
      };
      for (const col of missingCols) {
        delete payload[col];
      }
      return payload;
    });

    const { error } = await supabase
      .from('smp_meetings')
      .upsert(payloads.length === 1 ? payloads[0] : payloads);

    if (!error) {
      return { error: null };
    }

    const missingCol = extractMissingMeetingColumn(error, payloads[0]);
    if (missingCol && !missingCols.has(missingCol)) {
      missingCols.add(missingCol);
      continue;
    }

    return { error: error.message || 'Gagal menyimpan data agenda rapat ke Supabase.' };
  }

  return { error: 'Gagal menyesuaikan skema kolom tabel smp_meetings di Supabase.' };
}

export async function fetchMeetings(): Promise<Meeting[]> {
  initLocalStorage();
  const supabase = getSupabase();

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('smp_meetings')
        .select('*')
        .order('meeting_date', { ascending: false });

      if (!error && Array.isArray(data)) {
        if (data.length > 0) {
          const mappedMeetings: Meeting[] = data.map(mapSupabaseMeetingRow);
          localStorage.setItem(KEY_MEETINGS, JSON.stringify(mappedMeetings));
          return mappedMeetings;
        } else {
          // Table exists but is empty -> auto seed
          const localMeetings = getCachedMeetings();
          if (localMeetings.length > 0) {
            upsertMeetingsWithSchemaFallback(supabase, localMeetings).catch((e) => {
              console.warn('Auto seed meetings warning:', e);
            });
          }
          return localMeetings;
        }
      }
    } catch (e) {
      console.warn('Fallback to local storage for meetings:', e);
    }
  }

  return getCachedMeetings();
}

// Single meeting fetch optimized for rapid mobile checkin lookup
export async function fetchSingleMeeting(meetingId: string): Promise<Meeting | null> {
  const cached = getCachedMeetings().find((m) => m.id === meetingId);
  if (cached) return cached;

  const supabase = getSupabase();
  if (supabase) {
    try {
      const { data, error } = await supabase.from('smp_meetings').select('*').eq('id', meetingId).single();
      if (!error && data) {
        const mapped = mapSupabaseMeetingRow(data);
        const current = getCachedMeetings();
        localStorage.setItem(KEY_MEETINGS, JSON.stringify([mapped, ...current.filter((m) => m.id !== mapped.id)]));
        return mapped;
      }
    } catch (e) {
      console.warn('Single meeting fetch error:', e);
    }
  }
  return null;
}

export async function saveMeeting(meeting: Meeting): Promise<Meeting> {
  const cleanNotes = extractMeetingTagsFromNotes(meeting.notes).cleanNotes;
  const resolvedTargetType: 'all' | 'custom' = meeting.target_type === 'custom' ? 'custom' : 'all';

  const cleanMeeting: Meeting = {
    ...meeting,
    id: isValidUUID(meeting.id) ? meeting.id : generateUUID(),
    title: meeting.title.trim(),
    category: meeting.category.trim(),
    room: meeting.room.trim(),
    leader_name: meeting.leader_name.trim(),
    leader_niy: meeting.leader_niy?.trim() || '',
    secretary_name: meeting.secretary_name?.trim() || '',
    secretary_niy: meeting.secretary_niy?.trim() || '',
    start_time: (meeting.start_time || '08:00').slice(0, 5),
    end_time: (meeting.end_time || '11:00').slice(0, 5),
    target_type: resolvedTargetType,
    invited_teacher_ids: resolvedTargetType === 'all' ? [] : meeting.invited_teacher_ids || [],
    letter_number: meeting.letter_number?.trim() || '-',
    letter_date: meeting.letter_date?.trim() || undefined,
    notes: cleanNotes,
    is_locked: Boolean(meeting.is_locked),
    locked_at: meeting.locked_at || undefined,
  };

  const previousRawMeetings = typeof window !== 'undefined' ? localStorage.getItem(KEY_MEETINGS) : null;

  // Instant local-first update
  const meetings = getCachedMeetings();
  const index = meetings.findIndex((m) => m.id === cleanMeeting.id);
  let updated: Meeting[];
  if (index >= 0) {
    updated = [...meetings];
    updated[index] = cleanMeeting;
  } else {
    updated = [cleanMeeting, ...meetings];
  }
  if (typeof window !== 'undefined') {
    localStorage.setItem(KEY_MEETINGS, JSON.stringify(updated));
  }

  const supabase = getSupabase();
  if (supabase) {
    const { error } = await upsertMeetingsWithSchemaFallback(supabase, [cleanMeeting]);
    if (error) {
      // Rollback localStorage cache so UI stays consistent with remote DB and caller handles the error
      if (typeof window !== 'undefined') {
        if (previousRawMeetings === null) {
          localStorage.removeItem(KEY_MEETINGS);
        } else {
          localStorage.setItem(KEY_MEETINGS, previousRawMeetings);
        }
      }
      throw new Error(error);
    }
  }
  return cleanMeeting;
}

export async function toggleLockMeeting(meetingId: string, isLocked: boolean): Promise<Meeting | null> {
  const meetings = getCachedMeetings();
  const meeting = meetings.find((m) => m.id === meetingId);
  if (!meeting) return null;

  const updated: Meeting = {
    ...meeting,
    is_locked: isLocked,
    locked_at: isLocked ? new Date().toISOString() : undefined,
  };

  return await saveMeeting(updated);
}

export async function deleteMeeting(id: string): Promise<void> {
  // Instant local update
  const meetings = getCachedMeetings();
  const updated = meetings.filter((m) => m.id !== id);
  localStorage.setItem(KEY_MEETINGS, JSON.stringify(updated));

  const attendances = getCachedAttendances();
  const updatedAtt = attendances.filter((a) => a.meeting_id !== id);
  localStorage.setItem(KEY_ATTENDANCES, JSON.stringify(updatedAtt));

  const supabase = getSupabase();
  if (supabase) {
    (async () => {
      try {
        await supabase.from('smp_attendances').delete().eq('meeting_id', id);
        await supabase.from('smp_meetings').delete().eq('id', id);
      } catch (e) {
        console.warn('Could not delete meeting in Supabase:', e);
      }
    })();
  }
}

// ---------------------------------------------------------------------------
// 3.1 MEETING CATEGORIES
// ---------------------------------------------------------------------------
const KEY_MEETING_CATEGORIES = 'smp_meeting_categories_v1';
export const DEFAULT_MEETING_CATEGORIES: string[] = [
  'Rapat Dinas',
  'Workshop',
  'Briefing',
  'MGMP',
  'Upacara',
  'Evaluasi & Raker',
  'Lainnya',
];

export function getMeetingCategories(): string[] {
  if (typeof window === 'undefined') return DEFAULT_MEETING_CATEGORIES;
  try {
    const stored = localStorage.getItem(KEY_MEETING_CATEGORIES);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {}
  return DEFAULT_MEETING_CATEGORIES;
}

export function saveMeetingCategories(categories: string[]): string[] {
  const clean = Array.from(new Set(categories.map((c) => c.trim()).filter(Boolean)));
  const finalCategories = clean.length > 0 ? clean : DEFAULT_MEETING_CATEGORIES;

  if (typeof window !== 'undefined') {
    localStorage.setItem(KEY_MEETING_CATEGORIES, JSON.stringify(finalCategories));
    const cachedProfile = getCachedProfile();
    localStorage.setItem(KEY_PROFILE, JSON.stringify({ ...cachedProfile, meeting_categories: finalCategories }));
    window.dispatchEvent(new CustomEvent('smp_categories_updated', { detail: finalCategories }));
  }

  const supabase = getSupabase();
  if (supabase) {
    (async () => {
      try {
        const cached = getCachedProfile();
        const { error } = await supabase
          .from('smp_school_profile')
          .update({ meeting_categories: finalCategories })
          .eq('id', cached.id);

        if (error && !error.message?.includes('meeting_categories') && error.code !== 'PGRST204') {
          await supabase
            .from('smp_school_profile')
            .update({ meeting_categories: finalCategories })
            .neq('school_name', '');
        }
      } catch (e) {
        console.warn('Could not sync meeting categories to Supabase:', e);
      }
    })();
  }

  return finalCategories;
}

export function addMeetingCategory(newCat: string): string[] {
  const cat = newCat.trim();
  if (!cat) return getMeetingCategories();
  const current = getMeetingCategories();
  if (!current.some((c) => c.toLowerCase() === cat.toLowerCase())) {
    const updated = [...current, cat];
    return saveMeetingCategories(updated);
  }
  return current;
}

export function deleteMeetingCategory(catToDelete: string): string[] {
  const current = getMeetingCategories();
  const filtered = current.filter((c) => c !== catToDelete);
  return saveMeetingCategories(filtered.length > 0 ? filtered : DEFAULT_MEETING_CATEGORIES);
}

export function resetMeetingCategories(): string[] {
  return saveMeetingCategories(DEFAULT_MEETING_CATEGORIES);
}

// ---------------------------------------------------------------------------
// 3.1.5 MEETING ROOMS / VENUES (DINAMIS)
// ---------------------------------------------------------------------------
const KEY_MEETING_ROOMS = 'smp_meeting_rooms_v1';
export const DEFAULT_MEETING_ROOMS: string[] = [
  'Aula Pertemuan Utama Yayasan',
  'Ruang Guru',
  'Ruang Kepala Sekolah',
  'Perpustakaan Sekolah',
  'Laboratorium Komputer',
  'Musholla / Masjid Sekolah',
];

export function getMeetingRooms(): string[] {
  if (typeof window === 'undefined') return DEFAULT_MEETING_ROOMS;
  try {
    const stored = localStorage.getItem(KEY_MEETING_ROOMS);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {}
  return DEFAULT_MEETING_ROOMS;
}

export function saveMeetingRooms(rooms: string[]): string[] {
  const clean = Array.from(new Set(rooms.map((r) => r.trim()).filter(Boolean)));
  const finalRooms = clean.length > 0 ? clean : DEFAULT_MEETING_ROOMS;

  if (typeof window !== 'undefined') {
    localStorage.setItem(KEY_MEETING_ROOMS, JSON.stringify(finalRooms));
    const cachedProfile = getCachedProfile();
    localStorage.setItem(KEY_PROFILE, JSON.stringify({ ...cachedProfile, meeting_rooms: finalRooms }));
    window.dispatchEvent(new CustomEvent('smp_meeting_rooms_updated', { detail: finalRooms }));
  }

  const supabase = getSupabase();
  if (supabase) {
    (async () => {
      try {
        const cached = getCachedProfile();
        const { error } = await supabase
          .from('smp_school_profile')
          .update({ meeting_rooms: finalRooms })
          .eq('id', cached.id);

        if (error && !error.message?.includes('meeting_rooms') && error.code !== 'PGRST204') {
          await supabase
            .from('smp_school_profile')
            .update({ meeting_rooms: finalRooms })
            .neq('school_name', '');
        }
      } catch (e) {
        console.warn('Could not sync meeting rooms to Supabase:', e);
      }
    })();
  }

  return finalRooms;
}

export function addMeetingRoom(newRoom: string): string[] {
  const room = newRoom.trim();
  if (!room) return getMeetingRooms();
  const current = getMeetingRooms();
  if (!current.some((r) => r.toLowerCase() === room.toLowerCase())) {
    return saveMeetingRooms([...current, room]);
  }
  return current;
}

export function deleteMeetingRoom(roomToDelete: string): string[] {
  const current = getMeetingRooms();
  const filtered = current.filter((r) => r !== roomToDelete);
  return saveMeetingRooms(filtered.length > 0 ? filtered : DEFAULT_MEETING_ROOMS);
}

export function resetMeetingRooms(): string[] {
  return saveMeetingRooms(DEFAULT_MEETING_ROOMS);
}

// ---------------------------------------------------------------------------
// 3.1.6 WAHA WHATSAPP GROUPS LIST (Tersimpan di DB & Lokal)
// ---------------------------------------------------------------------------
const KEY_WAHA_GROUPS = 'smp_waha_groups_v1';

export function getWahaGroups(profile?: SchoolProfile): WahaGroup[] {
  const activeProfile = profile || getCachedProfile();
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem(KEY_WAHA_GROUPS);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.filter((g: any) => g && g.group_id);
        }
      }
    } catch {}
  }

  if (Array.isArray(activeProfile.waha_groups) && activeProfile.waha_groups.length > 0) {
    return activeProfile.waha_groups.filter((g) => g && g.group_id);
  }

  if (activeProfile.waha_group_id && activeProfile.waha_group_id.trim()) {
    return [
      {
        id: 'default-school-group',
        name: 'Grup Utama Sekolah',
        group_id: activeProfile.waha_group_id.trim(),
        is_default: true,
      },
    ];
  }

  return [];
}

export async function saveWahaGroups(groups: WahaGroup[]): Promise<{ groups: WahaGroup[]; syncedToDb: boolean }> {
  // Deduplicate by group_id
  const map = new Map<string, WahaGroup>();
  for (const g of groups) {
    const cleanGroupId = String(g.group_id || '').trim();
    const cleanName = String(g.name || '').trim() || cleanGroupId;
    if (!cleanGroupId) continue;
    if (!map.has(cleanGroupId)) {
      map.set(cleanGroupId, {
        id: g.id || generateUUID(),
        name: cleanName,
        group_id: cleanGroupId,
        is_default: Boolean(g.is_default),
      });
    }
  }

  const finalGroups = Array.from(map.values());
  if (finalGroups.length > 0 && !finalGroups.some((g) => g.is_default)) {
    finalGroups[0].is_default = true;
  }
  const defaultGroupId = finalGroups.find((g) => g.is_default)?.group_id || finalGroups[0]?.group_id || '';

  if (typeof window !== 'undefined') {
    localStorage.setItem(KEY_WAHA_GROUPS, JSON.stringify(finalGroups));
    const cachedProfile = getCachedProfile();
    localStorage.setItem(
      KEY_PROFILE,
      JSON.stringify({
        ...cachedProfile,
        waha_group_id: defaultGroupId,
        waha_groups: finalGroups,
      })
    );
    window.dispatchEvent(new CustomEvent('smp_waha_groups_updated', { detail: finalGroups }));
  }

  let syncedToDb = false;
  const supabase = getSupabase();
  if (supabase) {
    try {
      const cached = getCachedProfile();
      const { error } = await supabase
        .from('smp_school_profile')
        .update({ waha_groups: finalGroups, waha_group_id: defaultGroupId })
        .eq('id', cached.id);

      if (!error) {
        syncedToDb = true;
      } else {
        // Always update waha_group_id cleanly
        await supabase
          .from('smp_school_profile')
          .update({ waha_group_id: defaultGroupId })
          .eq('id', cached.id);

        // Fallback store full JSON list in smp_message_templates
        const { error: fbErr } = await supabase.from('smp_message_templates').upsert({
          id: '__waha_groups_v1',
          title: 'Daftar Grup WhatsApp (WAHA)',
          template_content: JSON.stringify(finalGroups),
          variables: [],
          updated_at: new Date().toISOString(),
        });
        if (!fbErr) syncedToDb = true;
      }
    } catch (e) {
      console.warn('Could not sync waha_groups to Supabase:', e);
    }
  }

  return { groups: finalGroups, syncedToDb };
}

export async function addWahaGroup(
  name: string,
  groupId: string,
  setAsDefault = false
): Promise<{ groups: WahaGroup[]; syncedToDb: boolean }> {
  const cleanId = groupId.trim();
  const cleanName = name.trim() || cleanId;
  if (!cleanId) return { groups: getWahaGroups(), syncedToDb: false };

  const current = getWahaGroups();
  const existingIdx = current.findIndex((g) => g.group_id.trim() === cleanId);
  let next: WahaGroup[];
  if (existingIdx >= 0) {
    next = current.map((g, idx) => ({
      ...g,
      name: idx === existingIdx ? cleanName : g.name,
      is_default: setAsDefault ? idx === existingIdx : g.is_default,
    }));
  } else {
    const base = setAsDefault ? current.map((g) => ({ ...g, is_default: false })) : [...current];
    next = [
      ...base,
      {
        id: generateUUID(),
        name: cleanName,
        group_id: cleanId,
        is_default: setAsDefault || base.length === 0,
      },
    ];
  }
  return saveWahaGroups(next);
}

export async function deleteWahaGroup(id: string): Promise<{ groups: WahaGroup[]; syncedToDb: boolean }> {
  const current = getWahaGroups().filter((g) => g.id !== id);
  return saveWahaGroups(current);
}

export async function setDefaultWahaGroup(id: string): Promise<{ groups: WahaGroup[]; syncedToDb: boolean }> {
  const current = getWahaGroups().map((g) => ({
    ...g,
    is_default: g.id === id,
  }));
  return saveWahaGroups(current);
}

// ---------------------------------------------------------------------------
// 3.1.7 AUTO REMINDER CONFIG & SENT HISTORY (Tersimpan di DB & Lokal)
// ---------------------------------------------------------------------------
const KEY_AUTO_REMINDER = 'smp_auto_reminder_v1';
const KEY_AUTO_REMINDER_HISTORY = 'smp_auto_reminder_sent_v1';

export const DEFAULT_AUTO_REMINDER_CONFIG: AutoReminderConfig = {
  enabled: false,
  remind_before_minutes: 30,
  rsvp_remind_hours_before: 0,
  target_mode: 'unpresent_teachers',
  target_group_id: '',
};

export interface AutoReminderHistoryItem {
  key: string; // e.g. "pre_<meetingId>_<date>" or "rsvp_<meetingId>_<date>"
  meeting_id: string;
  meeting_title: string;
  type: 'pre_meeting' | 'rsvp_before';
  sent_at: string;
  recipient_count: number;
  summary: string;
}

export function getAutoReminderConfig(profile?: SchoolProfile): AutoReminderConfig {
  const activeProfile = profile || getCachedProfile();
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem(KEY_AUTO_REMINDER);
      if (stored) {
        return { ...DEFAULT_AUTO_REMINDER_CONFIG, ...JSON.parse(stored) };
      }
    } catch {}
  }
  if (activeProfile.auto_reminder_config) {
    return { ...DEFAULT_AUTO_REMINDER_CONFIG, ...activeProfile.auto_reminder_config };
  }
  return DEFAULT_AUTO_REMINDER_CONFIG;
}

export async function saveAutoReminderConfig(
  config: AutoReminderConfig
): Promise<{ config: AutoReminderConfig; syncedToDb: boolean }> {
  const clean: AutoReminderConfig = {
    ...DEFAULT_AUTO_REMINDER_CONFIG,
    ...config,
    remind_before_minutes: Math.max(5, Number(config.remind_before_minutes) || 30),
    rsvp_remind_hours_before: Math.max(0, Number(config.rsvp_remind_hours_before) || 0),
  };

  if (typeof window !== 'undefined') {
    localStorage.setItem(KEY_AUTO_REMINDER, JSON.stringify(clean));
    const cachedProfile = getCachedProfile();
    localStorage.setItem(
      KEY_PROFILE,
      JSON.stringify({ ...cachedProfile, auto_reminder_config: clean })
    );
    window.dispatchEvent(new CustomEvent('smp_auto_reminder_updated', { detail: clean }));
  }

  let syncedToDb = false;
  const supabase = getSupabase();
  if (supabase) {
    try {
      const cached = getCachedProfile();
      const { error } = await supabase
        .from('smp_school_profile')
        .update({ auto_reminder_config: clean })
        .eq('id', cached.id);

      if (!error) {
        syncedToDb = true;
      } else {
        const { error: fbErr } = await supabase.from('smp_message_templates').upsert({
          id: '__auto_reminder_v1',
          title: 'Konfigurasi Auto Reminder',
          template_content: JSON.stringify(clean),
          variables: [],
          updated_at: new Date().toISOString(),
        });
        if (!fbErr) syncedToDb = true;
      }
    } catch (e) {
      console.warn('Could not sync auto_reminder_config to Supabase:', e);
    }
  }

  return { config: clean, syncedToDb };
}

export function getAutoReminderHistory(): AutoReminderHistoryItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(KEY_AUTO_REMINDER_HISTORY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function isAutoReminderAlreadySent(key: string): boolean {
  return getAutoReminderHistory().some((item) => item.key === key);
}

export function markAutoReminderSent(item: AutoReminderHistoryItem): void {
  if (typeof window === 'undefined') return;
  const current = getAutoReminderHistory().filter((x) => x.key !== item.key);
  const updated = [item, ...current].slice(0, 60);
  localStorage.setItem(KEY_AUTO_REMINDER_HISTORY, JSON.stringify(updated));
  window.dispatchEvent(new CustomEvent('smp_auto_reminder_history_updated', { detail: updated }));
}

export function clearAutoReminderHistory(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(KEY_AUTO_REMINDER_HISTORY);
  window.dispatchEvent(new CustomEvent('smp_auto_reminder_history_updated', { detail: [] }));
}

// ---------------------------------------------------------------------------
// 3.2 FINALIZE MEETING ATTENDANCE AS ABSENT (TIDAK HADIR)
// ---------------------------------------------------------------------------
export async function completeMeetingAndMarkAbsent(
  meetingId: string,
  teachers: Teacher[]
): Promise<{ updatedCount: number; attendances: Attendance[] }> {
  // 1. Mark meeting as completed
  const allMeetings = getCachedMeetings();
  const mIndex = allMeetings.findIndex((m) => m.id === meetingId);
  if (mIndex >= 0) {
    allMeetings[mIndex] = { ...allMeetings[mIndex], status: 'completed' };
    localStorage.setItem(KEY_MEETINGS, JSON.stringify(allMeetings));
  }

  // 2. Find active teachers without attendance in this meeting
  const targetMeeting = mIndex >= 0 ? allMeetings[mIndex] : undefined;
  let targetTeachers = teachers.filter((t) => t.is_active);
  if (targetMeeting && targetMeeting.target_type === 'custom') {
    const invitedSet = new Set(Array.isArray(targetMeeting.invited_teacher_ids) ? targetMeeting.invited_teacher_ids : []);
    targetTeachers = targetTeachers.filter((t) => invitedSet.has(t.id));
  }

  const allAttendances = getCachedAttendances();
  const meetingAtts = allAttendances.filter((a) => a.meeting_id === meetingId);
  const attendedTeacherIds = new Set(meetingAtts.map((a) => a.teacher_id));

  const nowIso = new Date().toISOString();
  const newAbsentAttendances: Attendance[] = [];

  for (const t of targetTeachers) {
    if (!attendedTeacherIds.has(t.id)) {
      const absentAtt: Attendance = {
        id: generateUUID(),
        meeting_id: meetingId,
        teacher_id: t.id,
        check_in_time: nowIso,
        status: 'alpa',
        method: 'manual',
        notes: 'Tidak Hadir (Otomatis saat rapat selesai)',
        wa_notified: false,
      };
      newAbsentAttendances.push(absentAtt);
      allAttendances.unshift(absentAtt);
    }
  }

  // 3. Persist attendances locally
  localStorage.setItem(KEY_ATTENDANCES, JSON.stringify(allAttendances));

  // 4. Sync to Supabase (awaited so subsequent refreshes do not fetch stale attendances)
  const supabase = getSupabase();
  if (supabase) {
    try {
      if (mIndex >= 0) {
        await supabase.from('smp_meetings').update({ status: 'completed' }).eq('id', meetingId);
      }
      if (newAbsentAttendances.length > 0) {
        await supabase.from('smp_attendances').upsert(newAbsentAttendances);
      }
    } catch (e) {
      console.warn('Could not sync completed meeting & absents to Supabase:', e);
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smp_attendance_recorded'));
  }

  return { updatedCount: newAbsentAttendances.length, attendances: allAttendances };
}

// ---------------------------------------------------------------------------
// 4. ATTENDANCES
// ---------------------------------------------------------------------------
export async function fetchAttendances(meetingId?: string): Promise<Attendance[]> {
  initLocalStorage();
  const supabase = getSupabase();

  if (supabase) {
    try {
      let query = supabase.from('smp_attendances').select('*');
      if (meetingId) {
        query = query.eq('meeting_id', meetingId);
      }
      const { data, error } = await query.order('check_in_time', { ascending: false });
      if (!error && Array.isArray(data)) {
        if (!meetingId) {
          localStorage.setItem(KEY_ATTENDANCES, JSON.stringify(data));
        }
        return data as Attendance[];
      }
    } catch (e) {
      console.warn('Fallback to local storage for attendances:', e);
    }
  }

  const all = getCachedAttendances();
  if (meetingId) {
    return all.filter((a) => a.meeting_id === meetingId);
  }
  return all;
}

export async function recordAttendance(params: {
  meetingId: string;
  teacherId: string;
  status: AttendanceStatus;
  method: AttendanceMethod;
  notes?: string;
  waNotified?: boolean;
}): Promise<{ attendance: Attendance; isNew: boolean }> {
  const all = getCachedAttendances();
  const existingIndex = all.findIndex((a) => a.meeting_id === params.meetingId && a.teacher_id === params.teacherId);

  const checkInTime = new Date().toISOString();
  let att: Attendance;
  let isNew = false;

  if (existingIndex >= 0) {
    att = {
      ...all[existingIndex],
      status: params.status,
      method: params.method,
      check_in_time: checkInTime,
      notes: params.notes ?? all[existingIndex].notes,
      wa_notified: params.waNotified ?? all[existingIndex].wa_notified,
    };
    all[existingIndex] = att;
  } else {
    isNew = true;
    att = {
      id: generateUUID(),
      meeting_id: params.meetingId,
      teacher_id: params.teacherId,
      check_in_time: checkInTime,
      status: params.status,
      method: params.method,
      notes: params.notes || '',
      wa_notified: params.waNotified || false,
    };
    all.unshift(att);
  }

  // Instant local persist
  localStorage.setItem(KEY_ATTENDANCES, JSON.stringify(all));

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smp_attendance_recorded', { detail: att }));
  }

  // Background sync to Supabase
  const supabase = getSupabase();
  if (supabase) {
    (async () => {
      try {
        const { error } = await supabase.from('smp_attendances').upsert(att);
        if (error) console.error('Error saving attendance to Supabase:', error.message);
      } catch (e) {
        console.warn('Could not sync attendance to Supabase:', e);
      }
    })();
  }

  return { attendance: att, isNew };
}

export async function deleteAttendance(id: string): Promise<void> {
  const attendances = getCachedAttendances();
  const updated = attendances.filter((a) => a.id !== id);
  localStorage.setItem(KEY_ATTENDANCES, JSON.stringify(updated));

  const supabase = getSupabase();
  if (supabase) {
    (async () => {
      try {
        const { error } = await supabase.from('smp_attendances').delete().eq('id', id);
        if (error) console.error('Error deleting attendance in Supabase:', error.message);
      } catch (e) {
        console.warn('Could not delete attendance in Supabase:', e);
      }
    })();
  }
}

export async function syncInitialDataToSupabase(): Promise<{ success: boolean; message: string }> {
  const supabase = getSupabase();
  if (!supabase) {
    return { success: false, message: 'Klien Supabase belum terhubung. Periksa URL dan Anon Key.' };
  }

  try {
    // 1. Sync Profile
    const profile = getCachedProfile();
    const profilePayload = {
      ...profile,
      headmaster_nip: profile.headmaster_niy,
    };
    await supabase.from('smp_school_profile').upsert(profilePayload);

    // 2. Sync Teachers
    const teachers = getCachedTeachers();
    const teachersPayload = teachers.map((t) => ({
      id: t.id,
      ptk_id: t.ptk_id,
      niy: t.niy || t.nip || '-',
      nip: t.niy || t.nip || '-',
      name: t.name,
      phone_wa: t.phone_wa || '',
      rank_group: t.rank_group,
      role_title: t.role_title,
      avatar_url: t.avatar_url || '',
      is_active: t.is_active,
    }));
    await supabase.from('smp_teachers').upsert(teachersPayload, { onConflict: 'ptk_id' });

    // 3. Sync Meetings
    const meetings = getCachedMeetings();
    if (meetings.length > 0) {
      await upsertMeetingsWithSchemaFallback(supabase, meetings);
    }

    return {
      success: true,
      message: `Berhasil menyinkronkan data profil sekolah, ${teachers.length} guru, dan ${meetings.length} agenda rapat ke database Supabase!`,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { success: false, message: `Gagal menyinkronkan data ke Supabase: ${msg}` };
  }
}

// ---------------------------------------------------------------------------
// INVITATION & EXPEDITION PERSISTENCE
// ---------------------------------------------------------------------------

export function getCachedInvitations(): Invitation[] {
  if (typeof window === 'undefined') return [];
  const stored = localStorage.getItem(KEY_INVITATIONS);
  if (!stored) return [];
  try {
    return JSON.parse(stored);
  } catch {
    return [];
  }
}

export async function fetchInvitations(): Promise<Invitation[]> {
  const cached = getCachedInvitations();
  const supabase = getSupabase();
  if (!supabase) return cached;

  try {
    const { data, error } = await supabase.from('smp_invitations').select('*');
    if (error) {
      // If table doesn't exist yet, silently use local cache
      return cached;
    }
    if (data && Array.isArray(data)) {
      const mergedMap = new Map<string, Invitation>();
      cached.forEach((item) => mergedMap.set(item.id, item));
      data.forEach((item: any) => mergedMap.set(item.id, item));
      const list = Array.from(mergedMap.values());
      localStorage.setItem(KEY_INVITATIONS, JSON.stringify(list));
      return list;
    }
  } catch (e) {
    console.warn('Could not fetch invitations from Supabase, using local:', e);
  }
  return cached;
}

export async function saveInvitation(invitation: Invitation): Promise<void> {
  const cleanInvitation: Invitation = {
    ...invitation,
    id: isValidUUID(invitation.id) ? invitation.id : generateUUID(),
  };

  const list = getCachedInvitations();
  const index = list.findIndex(
    (inv) => inv.id === cleanInvitation.id || (inv.meeting_id === cleanInvitation.meeting_id && inv.teacher_id === cleanInvitation.teacher_id)
  );
  const updated = [...list];
  if (index >= 0) {
    updated[index] = cleanInvitation;
  } else {
    updated.unshift(cleanInvitation);
  }
  localStorage.setItem(KEY_INVITATIONS, JSON.stringify(updated));

  const supabase = getSupabase();
  if (supabase) {
    try {
      const { error } = await supabase
        .from('smp_invitations')
        .upsert(cleanInvitation, { onConflict: 'meeting_id,teacher_id' });
      if (error) {
        console.warn('Upsert smp_invitations failed in Supabase:', error.message);
      }
    } catch (e) {
      console.warn('Could not sync invitation to Supabase:', e);
    }
  }
}

export async function saveBatchInvitations(invitations: Invitation[]): Promise<void> {
  if (invitations.length === 0) return;

  const sanitized = invitations.map((inv) => ({
    ...inv,
    id: isValidUUID(inv.id) ? inv.id : generateUUID(),
  }));

  const list = getCachedInvitations();
  const map = new Map<string, Invitation>();
  list.forEach((item) => map.set(`${item.meeting_id}_${item.teacher_id}`, item));
  sanitized.forEach((item) => map.set(`${item.meeting_id}_${item.teacher_id}`, item));

  const updated = Array.from(map.values());
  localStorage.setItem(KEY_INVITATIONS, JSON.stringify(updated));

  const supabase = getSupabase();
  if (supabase) {
    try {
      const { error } = await supabase
        .from('smp_invitations')
        .upsert(sanitized, { onConflict: 'meeting_id,teacher_id' });
      if (error) {
        console.warn('Batch upsert smp_invitations failed in Supabase:', error.message);
      }
    } catch (e) {
      console.warn('Could not sync batch invitations to Supabase:', e);
    }
  }
}

export async function deleteInvitation(id: string): Promise<void> {
  const list = getCachedInvitations();
  const updated = list.filter((inv) => inv.id !== id);
  localStorage.setItem(KEY_INVITATIONS, JSON.stringify(updated));

  const supabase = getSupabase();
  if (supabase) {
    (async () => {
      try {
        await supabase.from('smp_invitations').delete().eq('id', id);
      } catch (e) {
        // graceful
      }
    })();
  }
}

/**
 * Konfirmasi kehadiran mandiri (RSVP) oleh guru melalui link web WhatsApp
 */
export async function submitRsvpConfirmation(
  meetingId: string,
  teacherId: string,
  rsvpStatus: RsvpStatus,
  rsvpNotes?: string
): Promise<{ success: boolean; invitation?: Invitation; message: string }> {
  const list = getCachedInvitations();
  let existing = list.find((inv) => inv.meeting_id === meetingId && inv.teacher_id === teacherId);

  const nowIso = new Date().toISOString();

  if (!existing) {
    // Buat entri undangan jika belum ada
    existing = {
      id: generateUUID(),
      meeting_id: meetingId,
      teacher_id: teacherId,
      letter_number: '-',
      dispatch_date: new Date().toISOString().split('T')[0],
      dispatch_channel: 'whatsapp',
      dispatch_status: 'sent',
      sent_at: nowIso,
      rsvp_status: rsvpStatus,
      rsvp_notes: rsvpNotes || '',
      rsvp_at: nowIso,
      created_at: nowIso,
    };
  } else {
    existing = {
      ...existing,
      rsvp_status: rsvpStatus,
      rsvp_notes: rsvpNotes !== undefined ? rsvpNotes : existing.rsvp_notes,
      rsvp_at: nowIso,
    };
  }

  await saveInvitation(existing);

  const statusLabel =
    rsvpStatus === 'attending'
      ? 'Akan Hadir'
      : rsvpStatus === 'permission'
      ? 'Izin'
      : rsvpStatus === 'sick'
      ? 'Sakit'
      : 'Belum Konfirmasi';

  return {
    success: true,
    invitation: existing,
    message: `Konfirmasi kehadiran Anda (${statusLabel}) berhasil dicatat. Terima kasih!`,
  };
}

// ============================================================================
// DOCUMENT SIGNATURES (PERSISTENCE DIRECT TO SUPABASE + SEQUENTIAL WORKFLOW)
// ============================================================================

export function getCachedDocumentSignatures(meetingId?: string): DocumentSignature[] {
  if (typeof window === 'undefined') return [];
  const stored = localStorage.getItem(KEY_SIGNATURES);
  if (!stored) return [];
  try {
    const list: DocumentSignature[] = JSON.parse(stored);
    if (meetingId) {
      return list.filter((s) => s.meeting_id === meetingId);
    }
    return list;
  } catch {
    return [];
  }
}


/**
 * Mengambil seluruh tanda tangan dokumen untuk suatu rapat secara langsung dari Supabase Database.
 * Memprioritaskan database PostgreSQL dan memperbarui cache lokal.
 */
export async function fetchDocumentSignatures(meetingId: string): Promise<DocumentSignature[]> {
  const cachedAll = getCachedDocumentSignatures();
  const cachedForMeeting = cachedAll.filter((s) => s.meeting_id === meetingId);

  const supabase = getSupabase();
  if (supabase) {
    try {
      // 1. Coba baca dari tabel smp_document_signatures
      const { data, error } = await supabase
        .from('smp_document_signatures')
        .select('*')
        .eq('meeting_id', meetingId)
        .order('step_order', { ascending: true });

      if (!error && data && Array.isArray(data)) {
        // Sync ke cache lokal
        const otherMeetingsSigs = cachedAll.filter((s) => s.meeting_id !== meetingId);
        const merged = [...otherMeetingsSigs, ...data];
        localStorage.setItem(KEY_SIGNATURES, JSON.stringify(merged));
        return data as DocumentSignature[];
      } else if (error && error.code === '42P01') {
        // Table doesn't exist yet, try creating table or fallback
        console.warn('Tabel smp_document_signatures belum ada di Supabase, menggunakan cache lokal.');
      }
    } catch (e) {
      console.warn('Error fetching signatures from Supabase:', e);
    }
  }

  return cachedForMeeting;
}

/**
 * Menyimpan data tanda tangan digital langsung ke database Supabase dan cache lokal.
 */
export async function saveDocumentSignature(sig: DocumentSignature): Promise<DocumentSignature> {
  const nowIso = new Date().toISOString();
  const cleanSig: DocumentSignature = {
    ...sig,
    id: sig.id || generateUUID(),
    created_at: sig.created_at || nowIso,
  };

  // 1. Simpan ke local cache segera
  const cached = getCachedDocumentSignatures();
  const idx = cached.findIndex((s) => s.id === cleanSig.id || (s.meeting_id === cleanSig.meeting_id && s.document_type === cleanSig.document_type && s.signer_role === cleanSig.signer_role));
  let updatedList: DocumentSignature[];
  if (idx >= 0) {
    updatedList = [...cached];
    updatedList[idx] = cleanSig;
  } else {
    updatedList = [...cached, cleanSig];
  }
  localStorage.setItem(KEY_SIGNATURES, JSON.stringify(updatedList));

  // 2. Simpan langsung ke Supabase PostgreSQL database
  const supabase = getSupabase();
  if (supabase) {
    try {
      const { error } = await supabase.from('smp_document_signatures').upsert(cleanSig);
      if (error) {
        console.warn('Gagal upsert ke smp_document_signatures di Supabase:', error.message);
      }
    } catch (err) {
      console.warn('Koneksi Supabase error saat menyimpan tanda tangan:', err);
    }
  }

  return cleanSig;
}

/**
 * Memastikan slot penandatangan terurut tersedia untuk suatu rapat.
 * Jika belum ada di DB / cache, otomatis dibuatkan:
 * 1. Laporan Daftar Hadir:
 *    - Tahap 1: Notulis Rapat
 *    - Tahap 2: Pimpinan Rapat
 *    - Tahap 3: Kepala Sekolah (Pengesahan Final dengan Stempel Kedinasan)
 * 2. Buku Ekspedisi:
 *    - Tahap 1: Petugas Ekspedisi / TU
 *    - Tahap 2: Kepala Sekolah (Pengesahan Final dengan Stempel Kedinasan)
 */
export async function ensureMeetingSignatures(
  meeting: Meeting,
  profile: SchoolProfile,
  teachers: Teacher[]
): Promise<DocumentSignature[]> {
  const existing = await fetchDocumentSignatures(meeting.id);

  const needed: Omit<DocumentSignature, 'id' | 'created_at'>[] = [];

  // Pimpinan Rapat info
  const leaderTeacher = teachers.find((t) => t.name === meeting.leader_name);
  const leaderPhone = leaderTeacher?.phone_wa || '';
  const leaderNiy = meeting.leader_niy || leaderTeacher?.niy || leaderTeacher?.nip || '-';

  // Notulis info
  const secretaryTeacher = meeting.secretary_name ? teachers.find((t) => t.name === meeting.secretary_name) : undefined;
  const secretaryName = meeting.secretary_name || 'Notulis Rapat';
  const secretaryNiy = meeting.secretary_niy || secretaryTeacher?.niy || secretaryTeacher?.nip || '-';
  const secretaryPhone = secretaryTeacher?.phone_wa || '';

  // Kepala Sekolah info
  const headmasterName = profile.headmaster_name || 'Kepala Sekolah';
  const headmasterNiy = profile.headmaster_niy || profile.headmaster_nip || '-';
  const headmasterPhone = profile.headmaster_phone || profile.phone || '';

  // Staf Administrasi (menggantikan Petugas Ekspedisi)
  const adminStaffName = profile.admin_staff_name || 'Staf Administrasi';
  const adminStaffNiy = profile.admin_staff_niy || '-';
  const adminStaffPhone = profile.admin_staff_phone || '';

  // 1. Slot TTD Laporan Daftar Hadir (3 Tahap Terurut)
  // Step 1: Notulis
  if (!existing.some((s) => s.document_type === 'attendance_report' && s.signer_role === 'secretary')) {
    needed.push({
      meeting_id: meeting.id,
      document_type: 'attendance_report',
      signer_role: 'secretary',
      step_order: 1,
      signer_name: secretaryName,
      signer_niy: secretaryNiy,
      signer_phone: secretaryPhone,
      status: 'pending',
    });
  }

  // Step 2: Pimpinan Rapat
  if (!existing.some((s) => s.document_type === 'attendance_report' && s.signer_role === 'leader')) {
    needed.push({
      meeting_id: meeting.id,
      document_type: 'attendance_report',
      signer_role: 'leader',
      step_order: 2,
      signer_name: meeting.leader_name,
      signer_niy: leaderNiy,
      signer_phone: leaderPhone,
      status: 'pending',
    });
  }

  // Step 3: Kepala Sekolah
  const existingReportHeadSig = existing.find((s) => s.document_type === 'attendance_report' && s.signer_role === 'headmaster');
  if (!existingReportHeadSig) {
    needed.push({
      meeting_id: meeting.id,
      document_type: 'attendance_report',
      signer_role: 'headmaster',
      step_order: 3,
      signer_name: headmasterName,
      signer_niy: headmasterNiy,
      signer_phone: headmasterPhone,
      status: 'pending',
    });
  } else if (existingReportHeadSig.status === 'pending' && !existingReportHeadSig.signer_phone && headmasterPhone) {
    existingReportHeadSig.signer_phone = headmasterPhone;
    saveDocumentSignature(existingReportHeadSig).catch(() => {});
  }

  // 2. Slot TTD Buku Ekspedisi (2 Tahap)
  // Step 1: Staf Administrasi (menggantikan Petugas Ekspedisi)
  const existingExpSig = existing.find((s) => s.document_type === 'expedition_book' && s.signer_role === 'expedition_officer');
  if (!existingExpSig) {
    needed.push({
      meeting_id: meeting.id,
      document_type: 'expedition_book',
      signer_role: 'expedition_officer',
      step_order: 1,
      signer_name: adminStaffName,
      signer_niy: adminStaffNiy,
      signer_phone: adminStaffPhone,
      status: 'pending',
    });
  } else if (existingExpSig.status === 'pending') {
    if (existingExpSig.signer_name === 'Petugas Ekspedisi / TU' || !existingExpSig.signer_phone) {
      existingExpSig.signer_name = adminStaffName;
      existingExpSig.signer_niy = adminStaffNiy;
      existingExpSig.signer_phone = adminStaffPhone;
      saveDocumentSignature(existingExpSig).catch(() => {});
    }
  }

  // Step 2: Kepala Sekolah
  const existingHeadSig = existing.find((s) => s.document_type === 'expedition_book' && s.signer_role === 'headmaster');
  if (!existingHeadSig) {
    needed.push({
      meeting_id: meeting.id,
      document_type: 'expedition_book',
      signer_role: 'headmaster',
      step_order: 2,
      signer_name: headmasterName,
      signer_niy: headmasterNiy,
      signer_phone: headmasterPhone,
      status: 'pending',
    });
  } else if (existingHeadSig.status === 'pending' && !existingHeadSig.signer_phone && headmasterPhone) {
    existingHeadSig.signer_phone = headmasterPhone;
    saveDocumentSignature(existingHeadSig).catch(() => {});
  }

  // 3. Slot TTD Surat Undangan Resmi (1 Tahap: Kepala Sekolah)
  const existingLetterHeadSig = existing.find(
    (s) => s.document_type === 'invitation_letter' && s.signer_role === 'headmaster'
  );
  if (!existingLetterHeadSig) {
    needed.push({
      meeting_id: meeting.id,
      document_type: 'invitation_letter',
      signer_role: 'headmaster',
      step_order: 1,
      signer_name: headmasterName,
      signer_niy: headmasterNiy,
      signer_phone: headmasterPhone,
      status: 'pending',
    });
  } else if (existingLetterHeadSig.status === 'pending') {
    const needsRefresh =
      existingLetterHeadSig.signer_name !== headmasterName ||
      existingLetterHeadSig.signer_niy !== headmasterNiy ||
      (!existingLetterHeadSig.signer_phone && Boolean(headmasterPhone));
    if (needsRefresh) {
      existingLetterHeadSig.signer_name = headmasterName;
      existingLetterHeadSig.signer_niy = headmasterNiy;
      existingLetterHeadSig.signer_phone = headmasterPhone || existingLetterHeadSig.signer_phone;
      saveDocumentSignature(existingLetterHeadSig).catch(() => {});
    }
  }

  if (needed.length > 0) {
    const toSave: DocumentSignature[] = needed.map((item) => ({
      ...item,
      id: generateUUID(),
      created_at: new Date().toISOString(),
    }));

    for (const sig of toSave) {
      await saveDocumentSignature(sig);
    }

    return await fetchDocumentSignatures(meeting.id);
  }

  return existing;
}

/**
 * Melakukan proses penandatanganan berjenjang (sequential approval)
 * Memvalidasi apakah tahap sebelumnya telah disetujui.
 */
export async function signDocumentStep(
  meetingId: string,
  docType: DocumentType,
  role: SignerRole,
  notes?: string
): Promise<{ success: boolean; signature?: DocumentSignature; message: string; nextSignerRole?: SignerRole }> {
  const sigs = await fetchDocumentSignatures(meetingId);
  const target = sigs.find((s) => s.document_type === docType && s.signer_role === role);

  if (!target) {
    return { success: false, message: 'Slot penandatangan tidak ditemukan.' };
  }

  // Aturan Berjenjang: Cek apakah penandatangan pada step_order sebelumnya sudah signed
  if (target.step_order > 1) {
    const previousSigner = sigs.find(
      (s) => s.document_type === docType && s.step_order === target.step_order - 1
    );
    if (!previousSigner || previousSigner.status !== 'signed') {
      const prevRoleName =
        previousSigner?.signer_role === 'secretary'
          ? 'Notulis Rapat'
          : previousSigner?.signer_role === 'leader'
          ? 'Pimpinan Rapat'
          : 'Petugas Ekspedisi';
      return {
        success: false,
        message: `Pengesahan belum dapat dilakukan. Menunggu tanda tangan dari ${prevRoleName} terlebih dahulu.`,
      };
    }
  }

  // Buat kode verifikasi unik bersertifikasi (misal: DEP-2026-X8F9A)
  const roleCode = role.substring(0, 3).toUpperCase();
  const randomSuffix = Math.random().toString(36).substring(2, 7).toUpperCase();
  const year = new Date().getFullYear();
  const verificationCode = `DEP-${year}-${roleCode}${randomSuffix}`;

  const updated: DocumentSignature = {
    ...target,
    status: 'signed',
    signed_at: new Date().toISOString(),
    verification_code: verificationCode,
    rejection_notes: notes || undefined,
  };

  await saveDocumentSignature(updated);

  // Cari siapa penandatangan berikutnya dalam alur
  const nextSigner = sigs.find(
    (s) => s.document_type === docType && s.step_order === target.step_order + 1
  );

  // Hanya pengesahan akhir dokumen Daftar Hadir Rapat (`attendance_report`) yang mengunci & menyelesaikan rapat.
  // Pengesahan Buku Ekspedisi (`expedition_book`) dan Surat Undangan (`invitation_letter`) TIDAK mengunci rapat.
  const shouldLockAndCompleteMeeting = !nextSigner && docType === 'attendance_report';
  if (shouldLockAndCompleteMeeting) {
    const meetings = getCachedMeetings();
    const currentM = meetings.find((m) => m.id === meetingId);
    if (currentM) {
      await saveMeeting({
        ...currentM,
        status: 'completed',
        is_locked: true,
        locked_at: new Date().toISOString(),
      });
    }
  }

  return {
    success: true,
    signature: updated,
    nextSignerRole: nextSigner?.signer_role,
    message: `Dokumen berhasil disetujui dan disahkan secara elektronik. Kode Verifikasi: ${verificationCode}.${
      shouldLockAndCompleteMeeting
        ? ' Seluruh alur pengesahan daftar hadir telah selesai dan rapat otomatis terkunci resmi.'
        : !nextSigner && docType === 'invitation_letter'
        ? ' Surat undangan resmi telah disahkan dan QR Verifikasi Kepala Sekolah kini aktif.'
        : !nextSigner
        ? ' Seluruh alur pengesahan buku ekspedisi telah selesai.'
        : ''
    }`,
  };
}
