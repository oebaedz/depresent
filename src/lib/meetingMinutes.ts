import {
  ActionItem,
  ActionItemStatus,
  DiscussionItem,
  DiscussionSubNode,
  DiscussionTable,
  DocumentationPhoto,
  Meeting,
  MeetingMinutes,
  SchoolProfile,
} from '../types';
import { getSupabase } from './supabase';
import { formatIndonesianDateLong, formatIndonesianDay, getRomanMonth } from './invitationLetter';

const KEY_MEETING_MINUTES = 'smp_meeting_minutes_v1';

export function buildDefaultMinutesNumber(meeting?: Meeting): string {
  const dateStr = meeting?.meeting_date;
  let d = new Date();
  if (dateStr) {
    const parsed = new Date(dateStr);
    if (!isNaN(parsed.getTime())) d = parsed;
  }
  const romanMonth = getRomanMonth(d.getMonth());
  const year = d.getFullYear();

  const letterNum = meeting?.letter_number?.trim();
  if (letterNum && letterNum !== '-' && !letterNum.startsWith('???')) {
    const firstSegment = letterNum.split('/')[0]?.trim() || '001';
    return `${firstSegment}/BA-NOT/SMP/${romanMonth}/${year}`;
  }
  return `001/BA-NOT/SMP/${romanMonth}/${year}`;
}

export function buildDefaultMeetingMinutes(meeting?: Meeting): MeetingMinutes {
  const leader = meeting?.leader_name || 'Pimpinan Rapat';
  const title = meeting?.title || 'Kegiatan Rapat Kedinasan';
  const endTime = meeting?.end_time ? meeting.end_time.slice(0, 5) : 'selesai';

  return {
    meeting_id: meeting?.id || '',
    minutes_number: buildDefaultMinutesNumber(meeting),
    opening_notes: meeting
      ? `Kegiatan "${title}" dibuka oleh ${leader} tepat pada pukul ${
          meeting.start_time?.slice(0, 5) || '08:00'
        } WIB dengan bacaan basmalah dan pengarahan agenda rapat.`
      : '',
    discussion_items: [],
    decisions: [],
    action_items: [],
    documentation_photos: [],
    closing_notes: meeting
      ? `Kegiatan rapat ditutup pada pukul ${endTime} WIB dengan doa penutup majelis dalam keadaan tertib dan lancar.`
      : '',
    updated_at: new Date().toISOString(),
  };
}

function normalizeTables(raw: unknown): DiscussionTable[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((t, idx) => {
    const obj = (t || {}) as Partial<DiscussionTable>;
    const headers = Array.isArray(obj.headers) && obj.headers.length > 0
      ? obj.headers.map((h) => String(h ?? ''))
      : ['Kolom 1', 'Kolom 2'];
    const rows = Array.isArray(obj.rows)
      ? obj.rows.map((r) =>
          Array.isArray(r)
            ? headers.map((_, colIdx) => String(r[colIdx] ?? ''))
            : headers.map(() => '')
        )
      : [headers.map(() => '')];
    return {
      id: typeof obj.id === 'string' && obj.id ? obj.id : `tbl_${idx}_${Date.now()}`,
      title: typeof obj.title === 'string' ? obj.title : '',
      headers,
      rows,
    };
  });
}

function normalizeSubNodes(raw: unknown): DiscussionSubNode[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((n, idx) => {
    const obj = (n || {}) as Partial<DiscussionSubNode>;
    return {
      id: typeof obj.id === 'string' && obj.id ? obj.id : `sub_${idx}_${Date.now()}`,
      title: typeof obj.title === 'string' ? obj.title : '',
      notes: typeof obj.notes === 'string' ? obj.notes : '',
      tables: normalizeTables(obj.tables),
      children: normalizeSubNodes(obj.children),
    };
  });
}

function normalizeDiscussionItems(raw: unknown): DiscussionItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item, idx) => {
    const obj = (item || {}) as Partial<DiscussionItem>;
    return {
      id: typeof obj.id === 'string' && obj.id ? obj.id : `disc_${idx}_${Date.now()}`,
      topic: typeof obj.topic === 'string' ? obj.topic : '',
      summary: typeof obj.summary === 'string' ? obj.summary : '',
      presenter: typeof obj.presenter === 'string' ? obj.presenter : '',
      tables: normalizeTables(obj.tables),
      sub_items: normalizeSubNodes(obj.sub_items),
    };
  });
}

function normalizeMinutes(raw: Partial<MeetingMinutes> | null | undefined, meeting?: Meeting): MeetingMinutes {
  const base = buildDefaultMeetingMinutes(meeting);
  if (!raw) return base;

  return {
    meeting_id: raw.meeting_id || base.meeting_id,
    minutes_number: typeof raw.minutes_number === 'string' && raw.minutes_number.trim()
      ? raw.minutes_number
      : base.minutes_number,
    opening_notes: typeof raw.opening_notes === 'string' ? raw.opening_notes : base.opening_notes,
    discussion_items: normalizeDiscussionItems(raw.discussion_items),
    decisions: Array.isArray(raw.decisions) ? raw.decisions.filter((d): d is string => typeof d === 'string') : [],
    action_items: Array.isArray(raw.action_items) ? (raw.action_items as ActionItem[]) : [],
    documentation_photos: Array.isArray(raw.documentation_photos)
      ? (raw.documentation_photos as DocumentationPhoto[])
      : [],
    closing_notes: typeof raw.closing_notes === 'string' ? raw.closing_notes : base.closing_notes,
    updated_at: raw.updated_at || base.updated_at,
  };
}

function getCachedMinutesMap(): Record<string, MeetingMinutes> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(KEY_MEETING_MINUTES);
    return raw ? (JSON.parse(raw) as Record<string, MeetingMinutes>) : {};
  } catch {
    return {};
  }
}

function persistCachedMinutes(minutes: MeetingMinutes): void {
  if (typeof window === 'undefined' || !minutes.meeting_id) return;
  try {
    const map = getCachedMinutesMap();
    map[minutes.meeting_id] = minutes;
    localStorage.setItem(KEY_MEETING_MINUTES, JSON.stringify(map));
  } catch (err) {
    console.warn('Could not save meeting minutes to localStorage:', err);
  }
}

export function getCachedMeetingMinutes(meeting?: Meeting): MeetingMinutes {
  if (!meeting?.id) return buildDefaultMeetingMinutes(meeting);
  const map = getCachedMinutesMap();
  return normalizeMinutes(map[meeting.id], meeting);
}

export async function fetchMeetingMinutesFromDb(meeting: Meeting): Promise<MeetingMinutes> {
  const local = getCachedMeetingMinutes(meeting);
  const supabase = getSupabase();
  if (!supabase || !meeting.id) return local;

  try {
    const { data, error } = await supabase
      .from('smp_meeting_minutes')
      .select('*')
      .eq('meeting_id', meeting.id)
      .maybeSingle();

    if (!error && data) {
      const normalized = normalizeMinutes(data as Partial<MeetingMinutes>, meeting);
      persistCachedMinutes(normalized);
      return normalized;
    }

    // Fallback: cek penyimpanan kompatibilitas di smp_message_templates bila tabel smp_meeting_minutes belum dibuat
    const { data: tplData, error: tplError } = await supabase
      .from('smp_message_templates')
      .select('template_content')
      .eq('id', `__meeting_minutes_${meeting.id}`)
      .maybeSingle();

    if (!tplError && tplData?.template_content) {
      const parsed = JSON.parse(tplData.template_content) as Partial<MeetingMinutes>;
      const normalized = normalizeMinutes(parsed, meeting);
      persistCachedMinutes(normalized);
      return normalized;
    }
  } catch {
    // Abaikan kegagalan jaringan dan gunakan cache lokal
  }

  return local;
}

export async function saveMeetingMinutes(minutes: MeetingMinutes): Promise<MeetingMinutes> {
  const clean: MeetingMinutes = {
    ...minutes,
    updated_at: new Date().toISOString(),
  };

  persistCachedMinutes(clean);

  const supabase = getSupabase();
  if (supabase && clean.meeting_id) {
    try {
      const { error } = await supabase.from('smp_meeting_minutes').upsert({
        meeting_id: clean.meeting_id,
        minutes_number: clean.minutes_number,
        opening_notes: clean.opening_notes,
        discussion_items: clean.discussion_items,
        decisions: clean.decisions,
        action_items: clean.action_items,
        documentation_photos: clean.documentation_photos,
        closing_notes: clean.closing_notes,
        updated_at: clean.updated_at,
      });

      if (error) {
        // Fallback otomatis ke smp_message_templates agar sinkronisasi cloud tetap bekerja tanpa blokir migrasi
        await supabase.from('smp_message_templates').upsert({
          id: `__meeting_minutes_${clean.meeting_id}`,
          title: `Notulensi Rapat (${clean.meeting_id})`,
          template_content: JSON.stringify(clean),
          variables: [],
          updated_at: clean.updated_at,
        });
      }
    } catch {
      // Cache lokal sudah tersimpan aman
    }
  }

  return clean;
}

/**
 * Mengompresi foto dokumentasi kegiatan di browser (maks lebar/tinggi 1200px, JPEG 0.78)
 * sehingga file ringan (~80-150 KB/foto) untuk database maupun PDF paket.
 */
export async function compressDocumentationImage(
  file: File,
  maxDimension = 1200,
  quality = 0.78
): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Format gambar tidak valid atau rusak.'));
    image.src = rawDataUrl;
  });

  let { width, height } = img;
  if (width > maxDimension || height > maxDimension) {
    if (width >= height) {
      height = Math.round((height * maxDimension) / width);
      width = maxDimension;
    } else {
      width = Math.round((width * maxDimension) / height);
      height = maxDimension;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawDataUrl;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  return canvas.toDataURL('image/jpeg', quality);
}

export function getActionItemStatusLabel(status: ActionItemStatus): string {
  switch (status) {
    case 'done':
      return 'Selesai';
    case 'in_progress':
      return 'Dalam Proses';
    default:
      return 'Belum Mulai';
  }
}

export interface MeetingAttendanceSummary {
  total: number;
  hadir: number;
  terlambat: number;
  izin: number;
  sakit: number;
  tidakHadir: number;
  rate: number;
}

export function formatBeritaAcaraOpeningNarrative(
  meeting: Meeting | undefined,
  profile: SchoolProfile
): string {
  if (!meeting) return '';
  const dayName = formatIndonesianDay(meeting.meeting_date, 'AHAD');
  const dayTitle = dayName.charAt(0).toUpperCase() + dayName.slice(1).toLowerCase();
  const dateLong = formatIndonesianDateLong(meeting.meeting_date);
  const startTime = meeting.start_time?.slice(0, 5) || '08:00';
  const endTime = meeting.end_time?.slice(0, 5) || 'selesai';
  const schoolName = profile.school_name || 'Sekolah';
  const leader = meeting.leader_name || 'Pimpinan Rapat';
  const secretary = meeting.secretary_name || 'Notulis Rapat';

  return `Pada hari ini ${dayTitle}, tanggal ${dateLong}, pukul ${startTime} s.d. ${endTime} WIB bertempat di ${meeting.room}, ${schoolName} telah melaksanakan kegiatan kedinasan "${meeting.title}" (${meeting.category || 'Rapat Dinas'}) yang dipimpin oleh ${leader} serta dicatat oleh ${secretary}.`;
}

export function buildMinutesWhatsAppSummary(params: {
  meeting: Meeting;
  minutes: MeetingMinutes;
  stats: MeetingAttendanceSummary;
  profile: SchoolProfile;
}): string {
  const { meeting, minutes, stats, profile } = params;
  const schoolName = profile.school_name || 'Sekolah';
  const dayName = formatIndonesianDay(meeting.meeting_date, 'AHAD');
  const dateLong = formatIndonesianDateLong(meeting.meeting_date);
  const presentTotal = stats.hadir + stats.terlambat;

  const lines: string[] = [
    `📝 *RINGKASAN NOTULENSI & BERITA ACARA RAPAT*`,
    `*${schoolName}*`,
    ``,
    `📌 *Agenda:* ${meeting.title}`,
    `📄 *No. Berita Acara:* ${minutes.minutes_number || '-'}`,
    `📅 *Hari/Tanggal:* ${dayName}, ${dateLong}`,
    `⏰ *Waktu & Ruang:* ${meeting.start_time?.slice(0, 5)}–${meeting.end_time?.slice(0, 5)} WIB · ${meeting.room}`,
    `👤 *Pimpinan / Notulis:* ${meeting.leader_name} / ${meeting.secretary_name || '-'}`,
    ``,
    `📊 *Statistik Kehadiran:*`,
    `• Hadir: ${presentTotal}/${stats.total} peserta (${stats.rate}%)`,
    `• Izin/Sakit: ${stats.izin + stats.sakit} · Tidak Hadir: ${stats.tidakHadir}`,
  ];

  const cleanTopics = minutes.discussion_items.filter(
    (d) =>
      d.topic.trim() ||
      d.summary.trim() ||
      (d.sub_items && d.sub_items.length > 0) ||
      (d.tables && d.tables.length > 0)
  );
  if (cleanTopics.length > 0) {
    const appendSubNodes = (nodes: DiscussionSubNode[], prefix: string, indent: string) => {
      nodes.forEach((node, idx) => {
        if (!node.title.trim() && !node.notes?.trim()) return;
        const num = `${prefix}.${idx + 1}`;
        lines.push(`${indent}• ${num} ${node.title.trim() || 'Sub-topik'}`);
        if (node.children && node.children.length > 0) {
          appendSubNodes(node.children, num, `${indent}  `);
        }
      });
    };

    lines.push(``, `🗒️ *Pokok Pembahasan:*`);
    cleanTopics.forEach((d, idx) => {
      lines.push(`${idx + 1}. *${d.topic.trim() || 'Pembahasan'}*`);
      if (d.sub_items && d.sub_items.length > 0) {
        appendSubNodes(d.sub_items, String(idx + 1), '   ');
      }
    });
  }

  const cleanDecisions = minutes.decisions.filter((d) => d.trim());
  if (cleanDecisions.length > 0) {
    lines.push(``, `✅ *Keputusan & Kesepakatan:*`);
    cleanDecisions.forEach((dec, idx) => {
      lines.push(`${idx + 1}. ${dec.trim()}`);
    });
  }

  const cleanActions = minutes.action_items.filter((a) => a.task.trim());
  if (cleanActions.length > 0) {
    lines.push(``, `🎯 *Tindak Lanjut (PIC & Tenggat):*`);
    cleanActions.forEach((item, idx) => {
      const dueStr = item.due_date ? formatIndonesianDateLong(item.due_date) : 'Menyesuaikan';
      const picStr = item.pic_name?.trim() || 'Belum ditentukan';
      lines.push(
        `${idx + 1}. ${item.task.trim()} — *${picStr}* (Tenggat: ${dueStr} · ${getActionItemStatusLabel(item.status)})`
      );
    });
  }

  lines.push(
    ``,
    `_Notulensi resmi disusun melalui Sistem Presensi & Berita Acara dePresent._`
  );

  return lines.join('\n');
}
