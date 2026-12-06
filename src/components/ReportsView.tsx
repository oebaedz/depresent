import React, { useState, useEffect, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import {
  Printer,
  Download,
  FileSpreadsheet,
  CheckCircle2,
  Check,
  Share2,
  ShieldCheck,
  Send,
  Copy,
  ExternalLink,
  Lock,
  Unlock,
  ArrowRight,
  Clock,
  MoreHorizontal,
  ChevronDown,
  NotebookPen,
  X,
  Image as ImageIcon,
} from 'lucide-react';
import {
  Attendance,
  Meeting,
  MeetingMinutes,
  SchoolProfile,
  Teacher,
  DocumentSignature,
  SignerRole,
  WahaGroup,
} from '../types';
import { sortTeachersStructuralFirst } from '../lib/teacherGroups';
import { AbsentTeachersModal } from './AbsentTeachersModal';
import { DigitalSignatureBadge } from './DigitalSignatureBadge';
import {
  ensureMeetingSignatures,
  getCachedDocumentSignatures,
  getWahaGroups,
  toggleLockMeeting,
} from '../lib/storage';
import {
  buildDefaultMinutesNumber,
  fetchMeetingMinutesFromDb,
  formatBeritaAcaraOpeningNarrative,
  getActionItemStatusLabel,
  getCachedMeetingMinutes,
} from '../lib/meetingMinutes';
import { formatIndonesianDateLong, formatIndonesianDay } from '../lib/invitationLetter';
import { appendElementToPdf, captureElementAsPng } from '../lib/infographicExport';
import { invokeWahaNotification } from '../lib/waha';
import { buildRootPublicUrl } from '../lib/router';
import { DiscussionOutlinePrint } from './DiscussionOutlineRenderer';

type ReportDocMode = 'bundle' | 'berita_acara' | 'attendance';

interface ReportsViewProps {
  meetings: Meeting[];
  teachers: Teacher[];
  attendances: Attendance[];
  schoolProfile: SchoolProfile;
  selectedMeetingId?: string;
  onSelectMeetingId?: (id: string) => void;
  onNavigateToMinutes?: () => void;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  meetings,
  teachers,
  attendances,
  schoolProfile,
  selectedMeetingId: propSelectedMeetingId,
  onSelectMeetingId,
  onNavigateToMinutes,
}) => {
  const defaultMeeting =
    meetings.find((m) => m.status === 'active') ||
    meetings.find((m) => m.status !== 'upcoming') ||
    meetings[0];
  const [localSelectedMeetingId, setLocalSelectedMeetingId] = useState<string>(
    propSelectedMeetingId || defaultMeeting?.id || ''
  );

  useEffect(() => {
    if (propSelectedMeetingId && meetings.some((m) => m.id === propSelectedMeetingId)) {
      setLocalSelectedMeetingId(propSelectedMeetingId);
    }
  }, [propSelectedMeetingId, meetings]);

  const selectedMeetingId =
    propSelectedMeetingId && meetings.some((m) => m.id === propSelectedMeetingId)
      ? propSelectedMeetingId
      : localSelectedMeetingId;

  const handleChangeMeeting = (id: string) => {
    setLocalSelectedMeetingId(id);
    onSelectMeetingId?.(id);
  };
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);
  const [isAbsentModalOpen, setIsAbsentModalOpen] = useState(false);
  const [isWahaMenuOpen, setIsWahaMenuOpen] = useState(false);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [docMode, setDocMode] = useState<ReportDocMode>('bundle');
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  // WAHA Berita Acara & Report Modal
  const [isWahaBundleOpen, setIsWahaBundleOpen] = useState(false);
  const [wahaGroups, setWahaGroups] = useState<WahaGroup[]>(() => getWahaGroups(schoolProfile));
  const [selectedWahaGroupId, setSelectedWahaGroupId] = useState<string>(() => {
    const groups = getWahaGroups(schoolProfile);
    return groups.find((g) => g.is_default)?.group_id || groups[0]?.group_id || schoolProfile.waha_group_id || '';
  });
  const [wahaBundleMessage, setWahaBundleMessage] = useState('');
  const [isSendingBundleWaha, setIsSendingBundleWaha] = useState(false);

  useEffect(() => {
    const groups = getWahaGroups(schoolProfile);
    setWahaGroups(groups);
    if (!selectedWahaGroupId && groups.length > 0) {
      setSelectedWahaGroupId(groups.find((g) => g.is_default)?.group_id || groups[0].group_id);
    }
  }, [schoolProfile, selectedWahaGroupId]);

  const currentMeeting = meetings.find((m) => m.id === selectedMeetingId) || defaultMeeting;
  const isUpcoming = currentMeeting?.status === 'upcoming';

  // Load Notulensi / Berita Acara metadata for the selected meeting
  const [minutes, setMinutes] = useState<MeetingMinutes | null>(() =>
    currentMeeting ? getCachedMeetingMinutes(currentMeeting) : null
  );

  useEffect(() => {
    if (!currentMeeting) {
      setMinutes(null);
      return;
    }
    let isMounted = true;
    setMinutes(getCachedMeetingMinutes(currentMeeting));
    fetchMeetingMinutesFromDb(currentMeeting)
      .then((loaded) => {
        if (isMounted) setMinutes(loaded);
      })
      .catch(() => {});
    return () => {
      isMounted = false;
    };
  }, [currentMeeting?.id]);

  // Offscreen A4 PDF capture refs
  const baExportRef = useRef<HTMLDivElement>(null);
  const minutesExportRef = useRef<HTMLDivElement>(null);
  const photosExportRef = useRef<HTMLDivElement>(null);
  const attendanceExportRefs = useRef<(HTMLDivElement | null)[]>([]);

  const meetingAttendances = currentMeeting
    ? attendances.filter((a) => a.meeting_id === currentMeeting.id)
    : [];

  const attendanceMap = new Map<string, Attendance>();
  meetingAttendances.forEach((a) => attendanceMap.set(a.teacher_id, a));

  // Filter active teachers according to current meeting's target_type & invited_teacher_ids, sorted structural-first
  const isCustomMeeting =
    currentMeeting &&
    currentMeeting.target_type === 'custom' &&
    Array.isArray(currentMeeting.invited_teacher_ids) &&
    currentMeeting.invited_teacher_ids.length > 0;

  const activeTeachers = sortTeachersStructuralFirst(
    teachers
      .filter((t) => t.is_active)
      .filter((t) => !isCustomMeeting || currentMeeting.invited_teacher_ids!.includes(t.id))
  );

  // Digital Signatures state for this meeting
  const [signatures, setSignatures] = useState<DocumentSignature[]>(() => {
    return currentMeeting ? getCachedDocumentSignatures(currentMeeting.id) : [];
  });
  const [isLoadingSignatures, setIsLoadingSignatures] = useState(false);
  const [signatureFeedback, setSignatureFeedback] = useState<string | null>(null);

  const loadSignatures = async () => {
    if (!currentMeeting) return;
    setIsLoadingSignatures(true);
    try {
      const data = await ensureMeetingSignatures(currentMeeting, schoolProfile, activeTeachers);
      setSignatures(data);
    } catch (err) {
      console.warn('Failed to ensure meeting signatures:', err);
    } finally {
      setIsLoadingSignatures(false);
    }
  };

  useEffect(() => {
    loadSignatures();
  }, [currentMeeting?.id, schoolProfile.headmaster_name]);

  const total = activeTeachers.length;
  const hadir = meetingAttendances.filter((a) => a.status === 'hadir').length;
  const terlambat = meetingAttendances.filter((a) => a.status === 'terlambat').length;
  const izin = meetingAttendances.filter((a) => a.status === 'izin').length;
  const sakit = meetingAttendances.filter((a) => a.status === 'sakit').length;
  const tidakHadir = Math.max(0, total - (hadir + terlambat + izin + sakit));
  const rate = total > 0 ? Math.round(((hadir + terlambat) / total) * 100) : 0;

  const secretarySig = signatures.find(
    (s) => s.document_type === 'attendance_report' && s.signer_role === 'secretary'
  );
  const leaderSig = signatures.find(
    (s) => s.document_type === 'attendance_report' && s.signer_role === 'leader'
  );
  const headmasterSig = signatures.find(
    (s) => s.document_type === 'attendance_report' && s.signer_role === 'headmaster'
  );

  const isSecretarySigned = secretarySig?.status === 'signed';
  const isLeaderSigned = leaderSig?.status === 'signed';
  const isHeadmasterSigned = headmasterSig?.status === 'signed';

  // Find phone numbers
  const secretaryTeacher = teachers.find(
    (t) => t.name.toLowerCase() === currentMeeting?.secretary_name?.toLowerCase() || (t.niy && t.niy === currentMeeting?.secretary_niy)
  );
  const leaderTeacher = teachers.find(
    (t) => t.name.toLowerCase() === currentMeeting?.leader_name?.toLowerCase() || (t.niy && t.niy === currentMeeting?.leader_niy)
  );

  const secretaryPhone = secretaryTeacher?.phone_wa || secretarySig?.signer_phone || '';
  const leaderPhone = leaderTeacher?.phone_wa || leaderSig?.signer_phone || '';
  const headmasterPhone = schoolProfile.phone || headmasterSig?.signer_phone || '';

  const getSignUrl = (role: SignerRole) => {
    if (typeof window === 'undefined' || !currentMeeting) return '';
    return buildRootPublicUrl(`sign=${currentMeeting.id}&role=${role}&doc=attendance_report`);
  };

  const handleCopySignUrl = (role: SignerRole, label: string) => {
    if (isUpcoming) return;
    const url = getSignUrl(role);
    if (!url) return;
    navigator.clipboard.writeText(url);
    setSignatureFeedback(`Tautan persetujuan & TTD digital untuk ${label} berhasil disalin!`);
    setTimeout(() => setSignatureFeedback(null), 4000);
  };

  const handleSendSignWa = async (role: SignerRole, label: string, targetName: string, targetPhone?: string) => {
    if (!currentMeeting || isUpcoming) return;
    const url = getSignUrl(role);
    const textMsg = `*PERMOHONAN PENGESAHAN & TANDA TANGAN ELEKTRONIK*\n` +
      `Yth. Bapak/Ibu *${targetName}* (${label})\n` +
      `${schoolProfile.school_name || 'SMP Muhammadiyah 1 Gombong'}\n\n` +
      `Sehubungan dengan selesainya agenda rapat kedinasan:\n` +
      `📌 *${currentMeeting.title}*\n` +
      `📅 Hari/Tanggal: ${currentMeeting.meeting_date}\n` +
      `⏰ Waktu: ${currentMeeting.start_time.slice(0, 5)} - ${currentMeeting.end_time.slice(0, 5)} WIB\n` +
      `🏛️ Tempat: ${currentMeeting.room}\n\n` +
      `📊 *Rekapitulasi Kehadiran Peserta:*\n` +
      `- Total Pegawai: ${total} orang\n` +
      `- Hadir: ${hadir + terlambat} orang (${rate}%)\n` +
      `- Izin / Sakit: ${izin + sakit} orang\n` +
      `- Tidak Hadir: ${tidakHadir} orang\n\n` +
      `Mohon kesediaan Bapak/Ibu untuk memeriksa berkas daftar hadir dan membubuhkan Tanda Tangan Elektronik resmi melalui tautan di bawah ini:\n` +
      `👉 *Buka Lembar Pengesahan:*\n${url}\n\n` +
      `_Pesan otomatis dikirim melalui Sistem Presensi Resmi dePresent._`;

    if (targetPhone) {
      try {
        const res = await invokeWahaNotification({
          action: 'invitation_dispatch',
          recipient: targetPhone,
          message: textMsg,
          metadata: {
            meetingId: currentMeeting.id,
            role,
            type: 'signature_request',
          },
        });
        if (res.success) {
          setSignatureFeedback(`Permohonan TTD via WhatsApp berhasil dikirim ke ${targetName} (${targetPhone})!`);
          setTimeout(() => setSignatureFeedback(null), 4000);
          return;
        }
      } catch (e) {
        console.warn('Waha notification failed, opening wa.me fallback:', e);
      }
    }

    const cleanPhone = (targetPhone || '').replace(/\D/g, '');
    const waUrl = cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(textMsg)}`
      : `https://wa.me/?text=${encodeURIComponent(textMsg)}`;
    window.open(waUrl, '_blank');
    setSignatureFeedback(`Membuka WhatsApp untuk mengirim permohonan TTD ke ${targetName}.`);
    setTimeout(() => setSignatureFeedback(null), 4000);
  };

  // Print Handler (Clean white margins in print preview regardless of dark theme)
  const handlePrint = () => {
    if (isUpcoming) return;
    const isDark = document.documentElement.classList.contains('dark');
    if (isDark) {
      document.documentElement.classList.remove('dark');
    }

    requestAnimationFrame(() => {
      window.print();
      if (isDark) {
        const restoreDark = () => {
          document.documentElement.classList.add('dark');
          window.removeEventListener('afterprint', restoreDark);
        };
        window.addEventListener('afterprint', restoreDark);
        setTimeout(restoreDark, 1500);
      }
    });
  };

  // Chunk teachers cleanly for multi-page A4 JPEG PDF export
  const attendancePages = useMemo(() => {
    if (activeTeachers.length <= 13) {
      return [activeTeachers];
    }
    const pages: Teacher[][] = [];
    const firstPageSize = 16;
    const nextPageSize = 22;
    pages.push(activeTeachers.slice(0, firstPageSize));
    let idx = firstPageSize;
    while (idx < activeTeachers.length) {
      pages.push(activeTeachers.slice(idx, idx + nextPageSize));
      idx += nextPageSize;
    }
    return pages;
  }, [activeTeachers]);

  // Direct Compressed JPEG PDF Export (Berita Acara / Bundle / Daftar Hadir)
  const handleDownloadPdf = async () => {
    if (!currentMeeting || isUpcoming) return;
    setIsExportingPdf(true);
    try {
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
        compress: true,
      });

      const pageElements: HTMLElement[] = [];
      if ((docMode === 'bundle' || docMode === 'berita_acara') && baExportRef.current) {
        pageElements.push(baExportRef.current);
      }
      if (docMode === 'bundle' && minutesExportRef.current) {
        pageElements.push(minutesExportRef.current);
      }
      if (
        docMode === 'bundle' &&
        minutes &&
        minutes.documentation_photos.length > 0 &&
        photosExportRef.current
      ) {
        pageElements.push(photosExportRef.current);
      }
      if (docMode === 'bundle' || docMode === 'attendance') {
        attendanceExportRefs.current.forEach((el) => {
          if (el) pageElements.push(el);
        });
      }

      if (pageElements.length === 0) return;

      for (let i = 0; i < pageElements.length; i++) {
        await appendElementToPdf(pdf, pageElements[i], {
          pixelRatio: 1.65,
          quality: 0.86,
          addPageBefore: i > 0,
        });
      }

      const cleanTitle = currentMeeting.title.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
      const prefix =
        docMode === 'bundle'
          ? 'Laporan_Lengkap_Berita_Acara'
          : docMode === 'berita_acara'
          ? 'Berita_Acara'
          : 'Daftar_Hadir';
      const filename = `${prefix}_${cleanTitle || 'Rapat'}_${currentMeeting.meeting_date}.pdf`;
      pdf.save(filename);
      setExportSuccess(`File PDF "${filename}" berhasil diunduh.`);
      setTimeout(() => setExportSuccess(null), 4000);
    } catch (err) {
      console.error('Failed to export report PDF:', err);
      setSignatureFeedback('Gagal membuat file PDF. Silakan gunakan tombol Cetak sebagai alternatif.');
      setTimeout(() => setSignatureFeedback(null), 4000);
    } finally {
      setIsExportingPdf(false);
    }
  };

  // Open WAHA Bundle Modal
  const handleOpenWahaBundleModal = () => {
    if (!currentMeeting || isUpcoming) return;
    const validDecisions = (minutes?.decisions || []).filter((d) => d.trim());
    const validActions = (minutes?.action_items || []).filter((a) => a.task.trim());
    const lines = [
      `*BERITA ACARA & LAPORAN KEGIATAN*`,
      `${schoolProfile.school_name || 'SMP Muhammadiyah 1 Gombong'}`,
      ``,
      `📌 *Agenda:* ${currentMeeting.title}`,
      `📄 *Nomor BA:* ${minutes?.minutes_number || buildDefaultMinutesNumber(currentMeeting)}`,
      `📅 *Hari/Tanggal:* ${formatIndonesianDay(currentMeeting.meeting_date, 'AHAD')}, ${formatIndonesianDateLong(currentMeeting.meeting_date)}`,
      `⏰ *Waktu & Tempat:* ${currentMeeting.start_time.slice(0, 5)}–${currentMeeting.end_time.slice(0, 5)} WIB · ${currentMeeting.room}`,
      ``,
      `📊 *Statistik Kehadiran:*`,
      `• Hadir: ${hadir + terlambat}/${total} peserta (${rate}%)`,
      `• Tepat Waktu: ${hadir} · Terlambat: ${terlambat} · Izin/Sakit: ${izin + sakit} · Tidak Hadir: ${tidakHadir}`,
    ];
    if (validDecisions.length > 0) {
      lines.push(``);
      lines.push(`✅ *Pokok Keputusan:*`);
      validDecisions.slice(0, 6).forEach((d, idx) => lines.push(`${idx + 1}. ${d}`));
    }
    if (validActions.length > 0) {
      lines.push(``);
      lines.push(`📋 *Tindak Lanjut:*`);
      validActions.slice(0, 6).forEach((a, idx) =>
        lines.push(`${idx + 1}. ${a.task} — PIC: ${a.pic_name || '-'} (${a.due_date || '-'})`)
      );
    }
    lines.push(``);
    lines.push(`_Dikirim otomatis melalui sistem presensi & dokumentasi resmi dePresent._`);
    setWahaBundleMessage(lines.join('\n'));
    setIsWahaBundleOpen(true);
  };

  const handleSendBundleWaha = async () => {
    if (!currentMeeting || isUpcoming) return;
    const target = selectedWahaGroupId.trim();
    if (!target) {
      setSignatureFeedback('Pilih atau masukkan ID Grup WhatsApp tujuan terlebih dahulu.');
      setTimeout(() => setSignatureFeedback(null), 4000);
      return;
    }

    setIsSendingBundleWaha(true);
    try {
      let imagePayload: string | undefined;
      if (baExportRef.current) {
        const png = await captureElementAsPng(baExportRef.current);
        imagePayload = png.dataUrl;
      }

      const res = await invokeWahaNotification({
        action: 'group_recap',
        recipient: target,
        message: wahaBundleMessage,
        image: imagePayload,
        filename: imagePayload ? `berita-acara-${currentMeeting.id.slice(0, 6)}.png` : undefined,
        metadata: {
          meetingId: currentMeeting.id,
          type: 'berita_acara_bundle',
        },
      });

      if (!res.success) {
        setSignatureFeedback(`Gagal mengirim ke WAHA: ${res.message}`);
        setTimeout(() => setSignatureFeedback(null), 4500);
        return;
      }

      setIsWahaBundleOpen(false);
      setExportSuccess('Berita Acara & ringkasan laporan berhasil dikirim ke grup WhatsApp!');
      setTimeout(() => setExportSuccess(null), 4000);
    } catch (err) {
      console.error('Failed sending Berita Acara to WAHA:', err);
      setSignatureFeedback('Terjadi kesalahan saat mengirim Berita Acara ke WAHA.');
      setTimeout(() => setSignatureFeedback(null), 4000);
    } finally {
      setIsSendingBundleWaha(false);
    }
  };


  // Export to Excel XLSX using SheetJS
  const handleExportXLSX = () => {
    if (!currentMeeting || isUpcoming) return;

    // 1. Sheet Rekap
    const rekapData = [
      ['DAFTAR HADIR PESERTA KEGIATAN'],
      [schoolProfile.foundation_name || 'YAYASAN PENDIDIKAN HARAPAN BANGSA'],
      [schoolProfile.school_name || 'SMP HARAPAN BANGSA'],
      ['NPSN: ' + (schoolProfile.npsn || '-'), 'Alamat: ' + (schoolProfile.address || '-')],
      [],
      ['INFORMASI AGENDA RAPAT'],
      ['Nama Agenda:', currentMeeting.title],
      ['Kategori:', currentMeeting.category],
      ['Hari / Tanggal:', currentMeeting.meeting_date],
      ['Waktu Pelaksanaan:', `${currentMeeting.start_time} - ${currentMeeting.end_time} WIB`],
      ['Tempat / Ruang:', currentMeeting.room],
      ['Pimpinan Rapat:', currentMeeting.leader_name + (currentMeeting.leader_niy ? ` (NIY. ${currentMeeting.leader_niy})` : '')],
      ['Notulis Rapat:', (currentMeeting.secretary_name || '-') + (currentMeeting.secretary_niy ? ` (NIY. ${currentMeeting.secretary_niy})` : '')],
      [],
      ['RINGKASAN KEHADIRAN'],
      ['Total Pegawai Terdaftar:', total],
      ['Hadir Tepat Waktu:', hadir],
      ['Hadir Terlambat:', terlambat],
      ['Izin Dinas:', izin],
      ['Sakit:', sakit],
      ['Tidak Hadir:', tidakHadir],
      ['Persentase Kehadiran:', `${rate}%`],
      [],
      ['Mengetahui,', 'Pimpinan Rapat,', 'Notulis Rapat,'],
      ['Kepala Sekolah,', '', ''],
      [],
      [],
      [
        schoolProfile.headmaster_name,
        currentMeeting.leader_name,
        currentMeeting.secretary_name || '-',
      ],
      [
        'NIY. ' + (schoolProfile.headmaster_niy || '-'),
        'NIY. ' + (currentMeeting.leader_niy || '-'),
        'NIY. ' + (currentMeeting.secretary_niy || '-'),
      ],
    ];

    // 2. Sheet Rincian Peserta (Kolom Nama Pegawai satukan Nama & NIY)
    const detailHeaders = [
      'No',
      'Nama Pegawai',
      'Jabatan / Mata Pelajaran',
      'Pangkat / Status',
      'Status Kehadiran',
      'Jam Hadir',
      'Verifikasi',
      'Catatan / Keterangan',
    ];

    const detailRows = activeTeachers.map((t, idx) => {
      const att = attendanceMap.get(t.id);
      const isPresent = att && (att.status === 'hadir' || att.status === 'terlambat');
      const statusText = att
        ? att.status === 'alpa'
          ? 'TIDAK HADIR'
          : att.status.toUpperCase()
        : currentMeeting.status === 'completed'
        ? 'TIDAK HADIR'
        : 'BELUM HADIR';

      return [
        idx + 1,
        `${t.name} (NIY: ${t.niy || t.nip || '-'})`,
        t.role_title,
        t.rank_group,
        statusText,
        att ? new Date(att.check_in_time).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '-',
        isPresent ? 'Verified' : '-',
        att?.notes || '-',
      ];
    });

    const detailSheetData = [detailHeaders, ...detailRows];

    // Build workbook
    const wb = XLSX.utils.book_new();
    const wsRekap = XLSX.utils.aoa_to_sheet(rekapData);
    const wsDetail = XLSX.utils.aoa_to_sheet(detailSheetData);

    XLSX.utils.book_append_sheet(wb, wsRekap, 'Ringkasan Rapat');
    XLSX.utils.book_append_sheet(wb, wsDetail, 'Daftar Hadir Rinci');

    const cleanTitle = currentMeeting.title.substring(0, 30).replace(/[^a-zA-Z0-9]/g, '_');
    const filename = `Presensi_${cleanTitle}_${currentMeeting.meeting_date}.xlsx`;

    XLSX.writeFile(wb, filename);

    setExportSuccess(`File Excel "${filename}" berhasil diunduh!`);
    setTimeout(() => setExportSuccess(null), 4000);
  };

  const handleToggleLock = async () => {
    if (!currentMeeting || isUpcoming) return;
    const nextLocked = !currentMeeting.is_locked;
    if (nextLocked) {
      if (
        !window.confirm(
          `Kunci agenda rapat "${currentMeeting.title}"?\n\nSetelah dikunci, seluruh hasil pengesahan dan presensi berstatus resmi terkunci (data kehadiran dilindungi dari perubahan).`
        )
      ) {
        return;
      }
    } else {
      if (
        !window.confirm(
          `Buka kunci agenda rapat "${currentMeeting.title}"?\n\nPeringatan: Membuka kunci rapat memungkinkan perubahan data pada dokumen yang telah disahkan.`
        )
      ) {
        return;
      }
    }
    await toggleLockMeeting(currentMeeting.id, nextLocked);
    currentMeeting.is_locked = nextLocked;
    setSignatureFeedback(
      nextLocked
        ? `Rapat "${currentMeeting.title}" berhasil dikunci resmi (Status Disahkan & Dilindungi).`
        : `Kunci rapat "${currentMeeting.title}" berhasil dibuka.`
    );
    setTimeout(() => setSignatureFeedback(null), 4000);
    loadSignatures();
  };

  return (
    <div className="space-y-3 sm:space-y-5">
      {/* Top Header & Actions */}
      <div className="bg-white dark:bg-[#072b2f] p-3.5 sm:p-4 rounded-xl border border-slate-200 dark:border-[#0f4950] shadow-xs space-y-3 no-print">
        {/* Baris 1: Judul + Pilih Rapat + Aksi Utama Dokumen */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base lg:text-lg font-bold text-slate-900 dark:text-white">
                Laporan Resmi &amp; Berita Acara
              </h2>
              {currentMeeting?.is_locked && (
                <span className="text-[10px] font-bold text-amber-900 dark:text-amber-200 bg-amber-100 dark:bg-amber-950/80 border border-amber-300 dark:border-amber-700 px-2 py-0.5 rounded-md flex items-center gap-1">
                  <Lock className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                  <span>Terkunci</span>
                </span>
              )}
              {isCustomMeeting && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-teal-100 dark:bg-[#031e21] text-teal-900 dark:text-teal-200 border border-teal-200 dark:border-teal-800">
                  Khusus ({total})
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-teal-200/80 mt-0.5">
              Bundel Berita Acara, Notulensi &amp; Dokumentasi, Daftar Hadir ber-NIY, serta pengesahan QR 3 tahap.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full lg:w-auto">
            <select
              value={currentMeeting?.id || selectedMeetingId}
              onChange={(e) => handleChangeMeeting(e.target.value)}
              className="text-xs font-semibold border border-slate-300 dark:border-[#0f4950] rounded-lg px-3 py-2 bg-slate-50 dark:bg-[#031e21] text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-500 focus:outline-hidden w-full sm:w-64 lg:w-72 truncate min-w-0"
            >
              {meetings.map((m) => (
                <option key={m.id} value={m.id} className="bg-white dark:bg-[#072b2f] text-slate-900 dark:text-white">
                  {m.title} ({m.meeting_date}){m.is_locked ? ' [Terkunci]' : ''}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={isUpcoming || isExportingPdf}
                title={isUpcoming ? 'Fitur belum aktif (rapat berstatus Upcoming)' : 'Unduh PDF terkompresi sesuai mode dokumen aktif'}
                className="flex-1 sm:flex-initial px-3.5 py-2 bg-teal-800 hover:bg-teal-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg text-xs font-semibold transition-colors shadow-xs flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>{isExportingPdf ? 'Menyusun PDF...' : 'Unduh PDF'}</span>
              </button>

              <button
                type="button"
                onClick={handlePrint}
                disabled={isUpcoming}
                title={isUpcoming ? 'Fitur belum aktif (rapat berstatus Upcoming)' : 'Cetak lewat dialog print browser (dengan Footer Sistem)'}
                className="px-3.5 py-2 bg-white dark:bg-[#031e21] hover:bg-slate-100 dark:hover:bg-[#0b383d] disabled:opacity-50 disabled:cursor-not-allowed text-slate-800 dark:text-teal-100 border border-slate-300 dark:border-[#0f4950] rounded-lg text-xs font-semibold transition-colors shadow-xs flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 shrink-0" />
                <span>Cetak</span>
              </button>
            </div>
          </div>
        </div>

        {/* Baris 2: Mode Dokumen + Distribusi WAHA & Utilitas (Rapi Tanpa Sesak) */}
        <div className="pt-3 border-t border-slate-200 dark:border-[#0f4950] flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="inline-flex flex-wrap bg-slate-100 dark:bg-[#031e21] p-1 rounded-lg border border-slate-200 dark:border-[#0f4950] self-start">
            <button
              type="button"
              onClick={() => setDocMode('bundle')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                docMode === 'bundle'
                  ? 'bg-white dark:bg-[#072b2f] text-teal-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-teal-300/80 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Paket Lengkap
            </button>
            <button
              type="button"
              onClick={() => setDocMode('berita_acara')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                docMode === 'berita_acara'
                  ? 'bg-white dark:bg-[#072b2f] text-teal-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-teal-300/80 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Berita Acara
            </button>
            <button
              type="button"
              onClick={() => setDocMode('attendance')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                docMode === 'attendance'
                  ? 'bg-white dark:bg-[#072b2f] text-teal-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-teal-300/80 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Daftar Hadir
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-teal-200/80">
            <span className="font-mono tabular-nums text-[11px] mr-1">
              {minutes?.decisions.filter((d) => d.trim()).length || 0} keputusan · {minutes?.action_items.filter((a) => a.task.trim()).length || 0} tindak lanjut · {minutes?.documentation_photos.length || 0} foto
            </span>

            {onNavigateToMinutes && (
              <button
                type="button"
                onClick={onNavigateToMinutes}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-[#031e21] hover:bg-slate-200 dark:hover:bg-[#0b383d] text-teal-800 dark:text-teal-200 border border-slate-300 dark:border-[#0f4950] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <NotebookPen className="w-3.5 h-3.5" />
                <span>Edit Notulensi</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}

            {/* Dropdown Kirim WAHA */}
            <div className="relative">
              <button
                type="button"
                disabled={isUpcoming}
                onClick={() => {
                  setIsMoreMenuOpen(false);
                  setIsWahaMenuOpen((prev) => !prev);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
                title={isUpcoming ? 'Fitur belum aktif (rapat berstatus Upcoming)' : 'Pilih jenis laporan yang akan dikirim ke grup WhatsApp'}
              >
                <Send className="w-3.5 h-3.5" />
                <span>Kirim WAHA</span>
                <ChevronDown className="w-3.5 h-3.5 opacity-80" />
              </button>

              {isWahaMenuOpen && !isUpcoming && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setIsWahaMenuOpen(false)}
                  />
                  <div className="absolute right-0 mt-1.5 w-60 z-40 bg-white dark:bg-[#072b2f] border border-slate-200 dark:border-[#0f4950] rounded-xl shadow-xl py-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setIsWahaMenuOpen(false);
                        handleOpenWahaBundleModal();
                      }}
                      className="w-full px-3.5 py-2 text-left flex items-center gap-2 text-slate-700 dark:text-teal-100 hover:bg-slate-50 dark:hover:bg-[#0b383d] cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>Kirim Berita Acara &amp; Ringkasan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsWahaMenuOpen(false);
                        setIsAbsentModalOpen(true);
                      }}
                      className="w-full px-3.5 py-2 text-left flex items-center gap-2 text-slate-700 dark:text-teal-100 hover:bg-slate-50 dark:hover:bg-[#0b383d] cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                      <span>Kirim Pegawai Tidak Hadir</span>
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Dropdown Utilitas Lainnya */}
            <div className="relative">
              <button
                type="button"
                disabled={isUpcoming}
                onClick={() => {
                  setIsWahaMenuOpen(false);
                  setIsMoreMenuOpen((prev) => !prev);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 dark:bg-[#031e21] dark:hover:bg-[#0b383d] disabled:opacity-50 disabled:cursor-not-allowed text-slate-800 dark:text-teal-100 text-xs font-semibold border border-slate-300 dark:border-[#0f4950] transition-colors shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
              >
                <MoreHorizontal className="w-3.5 h-3.5" />
                <span>Lainnya</span>
                <ChevronDown className="w-3.5 h-3.5 opacity-70" />
              </button>

              {isMoreMenuOpen && !isUpcoming && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setIsMoreMenuOpen(false)}
                  />
                  <div className="absolute right-0 mt-1.5 w-52 z-40 bg-white dark:bg-[#072b2f] border border-slate-200 dark:border-[#0f4950] rounded-xl shadow-xl py-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setIsMoreMenuOpen(false);
                        handleExportXLSX();
                      }}
                      className="w-full px-3.5 py-2 text-left flex items-center gap-2 text-slate-700 dark:text-teal-100 hover:bg-slate-50 dark:hover:bg-[#0b383d] cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>Ekspor Excel (.xlsx)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMoreMenuOpen(false);
                        handleToggleLock();
                      }}
                      className="w-full px-3.5 py-2 text-left flex items-center gap-2 text-slate-700 dark:text-teal-100 hover:bg-slate-50 dark:hover:bg-[#0b383d] cursor-pointer"
                    >
                      {currentMeeting?.is_locked ? (
                        <Unlock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                      ) : (
                        <Lock className="w-3.5 h-3.5 text-slate-600 dark:text-teal-300 shrink-0" />
                      )}
                      <span>{currentMeeting?.is_locked ? 'Buka Kunci Rapat' : 'Kunci Rapat Resmi'}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Warning Banner when Meeting is Upcoming */}
      {isUpcoming && (
        <div className="p-2.5 sm:p-3 bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center gap-2 no-print shadow-xs">
          <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>
            Agenda rapat ini masih berstatus <strong>Belum Dimulai (Upcoming)</strong>. Fitur cetak laporan, ekspor Excel, rekap tidak hadir, penguncian rapat, dan pengesahan TTD digital dinonaktifkan hingga rapat dimulai.
          </span>
        </div>
      )}

      {/* Warning / Status Banner for Locked Meeting */}
      {currentMeeting?.is_locked && (
        <div className="p-2.5 sm:p-3 bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-between gap-2 no-print shadow-xs">
          <div className="flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              Rapat ini telah <strong>Disahkan &amp; Terkunci Resmi</strong>.
            </span>
          </div>
          <button
            onClick={handleToggleLock}
            className="text-[11px] underline font-bold hover:text-amber-950 dark:hover:text-amber-100 cursor-pointer shrink-0"
          >
            Buka Kunci
          </button>
        </div>
      )}

      {exportSuccess && (
        <div className="p-2.5 sm:p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 rounded-lg text-xs font-medium flex items-center gap-2 no-print">
          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>{exportSuccess}</span>
        </div>
      )}

      {signatureFeedback && (
        <div className="p-2.5 sm:p-3 bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 text-teal-900 dark:text-teal-200 rounded-lg text-xs font-medium flex items-center gap-2 no-print shadow-xs animate-in fade-in duration-200">
          <CheckCircle2 className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
          <span>{signatureFeedback}</span>
        </div>
      )}

      {/* PANEL KONTROL ALUR TANDA TANGAN DIGITAL BERJENJANG (WHATSAPP & SUPABASE DB) */}
      <div className="bg-white dark:bg-[#072b2f] p-3 sm:p-4 rounded-xl border border-slate-200 dark:border-[#0f4950] shadow-xs no-print space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 dark:border-[#0f4950] pb-2.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-teal-300 shrink-0" />
            <div>
              <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                <span>Persetujuan TTD Digital (WhatsApp)</span>
                {isHeadmasterSigned ? (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950 text-emerald-900 dark:text-emerald-300">
                    3/3 Sah
                  </span>
                ) : (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-300">
                    {(isSecretarySigned ? 1 : 0) + (isLeaderSigned ? 1 : 0)} / 3 Tahap
                  </span>
                )}
              </h3>
              <p className="hidden sm:block text-[11px] text-slate-600 dark:text-teal-200/80 mt-0.5">
                Alur berjenjang: Notulis ➔ Pimpinan Rapat ➔ Kepala Sekolah.
              </p>
            </div>
          </div>
        </div>

        {/* 3 Sequential Steps Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 sm:gap-3.5">
          {/* TAHAP 1: NOTULIS RAPAT */}
          <div className={`p-4 rounded-xl border transition-all ${
            isSecretarySigned
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800'
              : 'bg-slate-50 dark:bg-[#031e21] border-slate-300 dark:border-[#0f4950]'
          }`}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-200 dark:bg-[#0f4950] text-slate-800 dark:text-teal-100">
                Tahap 1 • Validasi
              </span>
              {isSecretarySigned ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Disahkan
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 dark:text-amber-400">
                  <Clock className="w-3.5 h-3.5" /> Menunggu TTD
                </span>
              )}
            </div>

            <h4 className="text-xs font-bold text-slate-900 dark:text-white">
              Notulis Rapat
            </h4>
            <p className="text-xs font-bold text-teal-800 dark:text-teal-300 truncate">
              {currentMeeting?.secretary_name || 'Belum Ditentukan'}
            </p>
            <p className="text-[10px] text-slate-600 dark:text-teal-300/80 font-mono mb-3">
              {currentMeeting?.secretary_niy ? `NIY. ${currentMeeting.secretary_niy}` : 'NIY: -'}
            </p>

            {isSecretarySigned ? (
              <div className="text-[10px] bg-white dark:bg-[#072b2f] p-2 rounded-lg border border-emerald-300 dark:border-emerald-800 space-y-0.5 mb-2">
                <div className="font-mono text-emerald-900 dark:text-emerald-300 font-bold truncate">
                  {secretarySig?.verification_code}
                </div>
                <div className="text-slate-600 dark:text-teal-300/80 font-medium">
                  Disahkan pukul {secretarySig?.signed_at ? new Date(secretarySig.signed_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '-'} WIB
                </div>
              </div>
            ) : (
              <div className="text-[10px] text-slate-600 dark:text-teal-300/70 mb-2">
                Tanda tangan QR verifikasi notula & daftar hadir.
              </div>
            )}

            <div className="flex items-center gap-1.5 pt-2 border-t border-slate-200 dark:border-[#0f4950]">
              <button
                type="button"
                disabled={isUpcoming}
                onClick={() => handleSendSignWa('secretary', 'Notulis Rapat', currentMeeting?.secretary_name || 'Notulis', secretaryPhone)}
                className="flex-1 py-1.5 px-2 bg-teal-700 hover:bg-teal-600 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors shadow-2xs"
                title={isUpcoming ? 'Rapat belum dimulai (Upcoming)' : 'Kirim tautan persetujuan TTD ke WhatsApp Notulis'}
              >
                <Send className="w-3 h-3" />
                <span>Kirim WA</span>
              </button>

              <button
                type="button"
                disabled={isUpcoming}
                onClick={() => handleCopySignUrl('secretary', 'Notulis')}
                className="p-1.5 bg-white dark:bg-[#072b2f] hover:bg-slate-100 dark:hover:bg-[#0b383d] disabled:opacity-50 disabled:cursor-not-allowed text-slate-800 dark:text-teal-100 border border-slate-300 dark:border-[#0f4950] rounded-lg text-[11px] cursor-pointer"
                title={isUpcoming ? 'Rapat belum dimulai (Upcoming)' : 'Salin tautan TTD Notulis'}
              >
                <Copy className="w-3.5 h-3.5" />
              </button>

              <a
                href={isUpcoming ? undefined : getSignUrl('secretary')}
                target="_blank"
                rel="noreferrer"
                aria-disabled={isUpcoming}
                onClick={(e) => { if (isUpcoming) e.preventDefault(); }}
                className={`p-1.5 bg-white dark:bg-[#072b2f] text-slate-800 dark:text-teal-100 border border-slate-300 dark:border-[#0f4950] rounded-lg text-[11px] flex items-center justify-center ${isUpcoming ? 'opacity-50 cursor-not-allowed' : 'hover:bg-slate-100 dark:hover:bg-[#0b383d] cursor-pointer'}`}
                title={isUpcoming ? 'Rapat belum dimulai (Upcoming)' : 'Buka form TTD Notulis'}
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {/* TAHAP 2: PIMPINAN RAPAT */}
          <div className={`p-4 rounded-xl border transition-all ${
            isLeaderSigned
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800'
              : !isSecretarySigned
              ? 'bg-slate-100 dark:bg-[#031e21]/50 border-slate-200 dark:border-[#0f4950]/60 opacity-80'
              : 'bg-slate-50 dark:bg-[#031e21] border-slate-300 dark:border-[#0f4950]'
          }`}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-200 dark:bg-[#0f4950] text-slate-800 dark:text-teal-100">
                Tahap 2 • Persetujuan
              </span>
              {isLeaderSigned ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Disahkan
                </span>
              ) : !isSecretarySigned ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-teal-300/80">
                  <Lock className="w-3.5 h-3.5" /> Menunggu Notulis
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 dark:text-amber-400">
                  <Clock className="w-3.5 h-3.5" /> Siap Ditandatangani
                </span>
              )}
            </div>

            <h4 className="text-xs font-bold text-slate-900 dark:text-white">
              Pimpinan Rapat
            </h4>
            <p className="text-xs font-bold text-teal-800 dark:text-teal-300 truncate">
              {currentMeeting?.leader_name || 'Belum Ditentukan'}
            </p>
            <p className="text-[10px] text-slate-600 dark:text-teal-300/80 font-mono mb-3">
              {currentMeeting?.leader_niy ? `NIY. ${currentMeeting.leader_niy}` : 'NIY: -'}
            </p>

            {isLeaderSigned ? (
              <div className="text-[10px] bg-white dark:bg-[#072b2f] p-2 rounded-lg border border-emerald-300 dark:border-emerald-800 space-y-0.5 mb-2">
                <div className="font-mono text-emerald-900 dark:text-emerald-300 font-bold truncate">
                  {leaderSig?.verification_code}
                </div>
                <div className="text-slate-600 dark:text-teal-300/80 font-medium">
                  Disahkan pukul {leaderSig?.signed_at ? new Date(leaderSig.signed_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '-'} WIB
                </div>
              </div>
            ) : (
              <div className="text-[10px] text-slate-600 dark:text-teal-300/70 mb-2">
                {!isSecretarySigned
                  ? 'Alur berjenjang: Notulis harus TTD terlebih dahulu.'
                  : 'Siap ditandatangani oleh pimpinan rapat (QR Code).'}
              </div>
            )}

            <div className="flex items-center gap-1.5 pt-2 border-t border-slate-200 dark:border-[#0f4950]">
              <button
                type="button"
                disabled={isUpcoming}
                onClick={() => handleSendSignWa('leader', 'Pimpinan Rapat', currentMeeting?.leader_name || 'Pimpinan', leaderPhone)}
                className="flex-1 py-1.5 px-2 bg-teal-700 hover:bg-teal-600 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors shadow-2xs"
                title={isUpcoming ? 'Rapat belum dimulai (Upcoming)' : 'Kirim tautan persetujuan TTD ke WhatsApp Pimpinan Rapat'}
              >
                <Send className="w-3 h-3" />
                <span>Kirim WA</span>
              </button>

              <button
                type="button"
                disabled={isUpcoming}
                onClick={() => handleCopySignUrl('leader', 'Pimpinan Rapat')}
                className="p-1.5 bg-white dark:bg-[#072b2f] hover:bg-slate-100 dark:hover:bg-[#0b383d] disabled:opacity-50 disabled:cursor-not-allowed text-slate-800 dark:text-teal-100 border border-slate-300 dark:border-[#0f4950] rounded-lg text-[11px] cursor-pointer"
                title={isUpcoming ? 'Rapat belum dimulai (Upcoming)' : 'Salin tautan TTD Pimpinan'}
              >
                <Copy className="w-3.5 h-3.5" />
              </button>

              <a
                href={isUpcoming ? undefined : getSignUrl('leader')}
                target="_blank"
                rel="noreferrer"
                aria-disabled={isUpcoming}
                onClick={(e) => { if (isUpcoming) e.preventDefault(); }}
                className={`p-1.5 bg-white dark:bg-[#072b2f] text-slate-800 dark:text-teal-100 border border-slate-300 dark:border-[#0f4950] rounded-lg text-[11px] flex items-center justify-center ${isUpcoming ? 'opacity-50 cursor-not-allowed' : 'hover:bg-slate-100 dark:hover:bg-[#0b383d] cursor-pointer'}`}
                title={isUpcoming ? 'Rapat belum dimulai (Upcoming)' : 'Buka form TTD Pimpinan'}
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {/* TAHAP 3: KEPALA SEKOLAH */}
          <div className={`p-4 rounded-xl border transition-all ${
            isHeadmasterSigned
              ? 'bg-blue-50 dark:bg-blue-950/30 border-blue-300 dark:border-blue-800'
              : !isLeaderSigned
              ? 'bg-slate-100 dark:bg-[#031e21]/50 border-slate-200 dark:border-[#0f4950]/60 opacity-80'
              : 'bg-slate-50 dark:bg-[#031e21] border-slate-300 dark:border-[#0f4950]'
          }`}>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-950 dark:text-blue-200 border border-blue-300 dark:border-blue-800">
                Tahap 3 • Pengesahan & QR Code
              </span>
              {isHeadmasterSigned ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-900 dark:text-blue-300">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Sah & Terverifikasi
                </span>
              ) : !isLeaderSigned ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-teal-300/80">
                  <Lock className="w-3.5 h-3.5" /> Menunggu Pimpinan
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 dark:text-amber-400">
                  <Clock className="w-3.5 h-3.5" /> Siap Disahkan
                </span>
              )}
            </div>

            <h4 className="text-xs font-bold text-slate-900 dark:text-white">
              Kepala Sekolah
            </h4>
            <p className="text-xs font-bold text-teal-800 dark:text-teal-300 truncate">
              {schoolProfile.headmaster_name || 'Kepala Sekolah'}
            </p>
            <p className="text-[10px] text-slate-600 dark:text-teal-300/80 font-mono mb-3">
              {schoolProfile.headmaster_niy ? `NIY. ${schoolProfile.headmaster_niy}` : 'NIY: -'}
            </p>

            {isHeadmasterSigned ? (
              <div className="text-[10px] bg-white dark:bg-[#072b2f] p-2 rounded-lg border border-blue-300 dark:border-blue-800 space-y-0.5 mb-2">
                <div className="font-mono text-blue-950 dark:text-blue-300 font-bold truncate">
                  {headmasterSig?.verification_code}
                </div>
                <div className="text-slate-600 dark:text-teal-300/80 font-medium">
                  Disahkan pukul {headmasterSig?.signed_at ? new Date(headmasterSig.signed_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '-'} WIB
                </div>
              </div>
            ) : (
              <div className="text-[10px] text-slate-600 dark:text-teal-300/70 mb-2">
                {!isLeaderSigned
                  ? 'Alur berjenjang: Pimpinan Rapat harus TTD terlebih dahulu.'
                  : 'Menerbitkan QR Code Verifikasi Otentik Resmi Sekolah.'}
              </div>
            )}

            <div className="flex items-center gap-1.5 pt-2 border-t border-slate-200 dark:border-[#0f4950]">
              <button
                type="button"
                disabled={isUpcoming}
                onClick={() => handleSendSignWa('headmaster', 'Kepala Sekolah', schoolProfile.headmaster_name || 'Kepala Sekolah', headmasterPhone)}
                className="flex-1 py-1.5 px-2 bg-blue-800 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors shadow-2xs"
                title={isUpcoming ? 'Rapat belum dimulai (Upcoming)' : 'Kirim tautan pengesahan TTD ke WhatsApp Kepala Sekolah'}
              >
                <Send className="w-3 h-3" />
                <span>Kirim WA</span>
              </button>

              <button
                type="button"
                disabled={isUpcoming}
                onClick={() => handleCopySignUrl('headmaster', 'Kepala Sekolah')}
                className="p-1.5 bg-white dark:bg-[#072b2f] hover:bg-slate-100 dark:hover:bg-[#0b383d] disabled:opacity-50 disabled:cursor-not-allowed text-slate-800 dark:text-teal-100 border border-slate-300 dark:border-[#0f4950] rounded-lg text-[11px] cursor-pointer"
                title={isUpcoming ? 'Rapat belum dimulai (Upcoming)' : 'Salin tautan TTD Kepala Sekolah'}
              >
                <Copy className="w-3.5 h-3.5" />
              </button>

              <a
                href={isUpcoming ? undefined : getSignUrl('headmaster')}
                target="_blank"
                rel="noreferrer"
                aria-disabled={isUpcoming}
                onClick={(e) => { if (isUpcoming) e.preventDefault(); }}
                className={`p-1.5 bg-white dark:bg-[#072b2f] text-slate-800 dark:text-teal-100 border border-slate-300 dark:border-[#0f4950] rounded-lg text-[11px] flex items-center justify-center ${isUpcoming ? 'opacity-50 cursor-not-allowed' : 'hover:bg-slate-100 dark:hover:bg-[#0b383d] cursor-pointer'}`}
                title={isUpcoming ? 'Rapat belum dimulai (Upcoming)' : 'Buka form TTD Kepala Sekolah'}
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      </div>

      {/* Official Printable Report Document */}
      <div className="bg-white text-slate-900 p-8 md:p-12 rounded-xl border border-slate-300 shadow-sm max-w-4xl mx-auto report-printable-area print:border-none print:shadow-none print:p-0 print:m-0 print:w-full print:max-w-none">
        <table className="w-full block print:table border-collapse border-none">
          <tbody className="block print:table-row-group">
        {/* ================================================================= */}
        {/* BAGIAN 1: BERITA ACARA KEGIATAN (SAAT MODE BUNDLE / BERITA ACARA) */}
        {/* ================================================================= */}
        {(docMode === 'bundle' || docMode === 'berita_acara') && currentMeeting && (
          <tr className="block print:table-row print-wrapper-row">
            <td className="block print:table-cell p-0 border-none">
          <div className={docMode === 'bundle' ? 'page-break-after pb-8 print:pb-0 border-b-2 border-dashed border-slate-300 print:border-none' : ''}>
            {/* Kop Surat */}
            <div className="border-b-4 border-double border-slate-900 pb-3 print:pb-2 mb-6 print:mb-3 text-center relative font-serif">
              <div className="absolute left-2 top-1 w-16 h-16 print:w-14 print:h-14 flex items-center justify-center font-bold text-xs text-blue-950 font-sans">
                {schoolProfile.logo_url ? (
                  <img
                    src={schoolProfile.logo_url}
                    alt="Logo"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="w-full h-full border border-slate-300 flex items-center justify-center text-slate-400">
                    LOGO
                  </div>
                )}
              </div>

              <div className="px-16">
                <h2 className="text-sm md:text-base font-black uppercase tracking-wider text-blue-950 leading-tight">
                  {schoolProfile.foundation_name || 'YAYASAN PENDIDIKAN HARAPAN BANGSA'}
                </h2>
                <h1 className="text-lg md:text-xl font-black uppercase tracking-tight text-slate-900 leading-tight mt-0.5">
                  {schoolProfile.school_name || 'SMP HARAPAN BANGSA'}
                </h1>
                <p className="text-[11px] text-slate-700 font-sans mt-1">
                  {schoolProfile.address || 'Jl. Ki Hajar Dewantara No. 45, Kompleks Yayasan'} · NPSN: {schoolProfile.npsn || '20104567'}
                </p>
                <p className="text-[10px] text-slate-600 font-sans">
                  Telepon: {schoolProfile.phone || '-'} · Email: {schoolProfile.email || '-'} · Website: {schoolProfile.website || '-'}
                </p>
              </div>
            </div>

            {/* Judul Berita Acara */}
            <div className="text-center space-y-1 mb-5 font-sans">
              <h2 className="text-sm md:text-base font-black uppercase underline tracking-wider text-slate-900">
                BERITA ACARA KEGIATAN
              </h2>
              <p className="text-xs font-mono font-bold text-slate-700">
                Nomor: {minutes?.minutes_number || buildDefaultMinutesNumber(currentMeeting)}
              </p>
            </div>

            {/* Paragraf Narasi Berita Acara */}
            <div className="text-xs leading-relaxed text-slate-900 text-justify mb-5 font-sans">
              {formatBeritaAcaraOpeningNarrative(currentMeeting, schoolProfile)}
            </div>

            {/* Tabel Rincian Pelaksanaan */}
            <div className="bg-slate-50 print:bg-white border border-slate-300 rounded-lg p-3.5 mb-5 font-sans text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <span className="text-slate-600 text-[10px] block">Agenda Kegiatan</span>
                  <strong className="text-slate-900">{currentMeeting.title}</strong>
                </div>
                <div>
                  <span className="text-slate-600 text-[10px] block">Hari / Tanggal &amp; Waktu</span>
                  <strong className="text-slate-900 font-mono tabular-nums">
                    {formatIndonesianDay(currentMeeting.meeting_date, 'AHAD')}, {formatIndonesianDateLong(currentMeeting.meeting_date)} ({currentMeeting.start_time.slice(0, 5)}–{currentMeeting.end_time.slice(0, 5)} WIB)
                  </strong>
                </div>
                <div>
                  <span className="text-slate-600 text-[10px] block">Tempat / Ruang</span>
                  <strong className="text-slate-900">{currentMeeting.room}</strong>
                </div>
                <div>
                  <span className="text-slate-600 text-[10px] block">Pimpinan &amp; Notulis Rapat</span>
                  <strong className="text-slate-900">
                    {currentMeeting.leader_name} / {currentMeeting.secretary_name || '-'}
                  </strong>
                </div>
              </div>
            </div>

            {/* Rekapitulasi Kehadiran Resmi */}
            <div className="mb-5 font-sans text-xs page-break-inside-avoid">
              <h4 className="font-bold text-slate-900 uppercase text-[11px] tracking-wide mb-2">
                I. Rekapitulasi Kehadiran Peserta
              </h4>
              <table className="w-full border-collapse border border-slate-400 text-center">
                <thead>
                  <tr className="bg-slate-100 text-[10px] uppercase font-bold text-slate-900">
                    <th className="border border-slate-400 py-1.5 px-2">Total Undangan</th>
                    <th className="border border-slate-400 py-1.5 px-2">Hadir Tepat</th>
                    <th className="border border-slate-400 py-1.5 px-2">Terlambat</th>
                    <th className="border border-slate-400 py-1.5 px-2">Izin / Sakit</th>
                    <th className="border border-slate-400 py-1.5 px-2">Tidak Hadir</th>
                    <th className="border border-slate-400 py-1.5 px-2">Persentase</th>
                  </tr>
                </thead>
                <tbody className="font-mono font-bold tabular-nums text-slate-900">
                  <tr>
                    <td className="border border-slate-300 py-1.5 px-2">{total}</td>
                    <td className="border border-slate-300 py-1.5 px-2 text-emerald-800">{hadir}</td>
                    <td className="border border-slate-300 py-1.5 px-2 text-amber-800">{terlambat}</td>
                    <td className="border border-slate-300 py-1.5 px-2 text-blue-800">{izin + sakit}</td>
                    <td className="border border-slate-300 py-1.5 px-2 text-rose-700">{tidakHadir}</td>
                    <td className="border border-slate-300 py-1.5 px-2">{rate}%</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Pokok Keputusan Rapat */}
            <div className="mb-5 font-sans text-xs page-break-inside-avoid">
              <h4 className="font-bold text-slate-900 uppercase text-[11px] tracking-wide mb-2">
                II. Pokok-Pokok Keputusan &amp; Hasil Kegiatan
              </h4>
              {minutes && minutes.decisions.filter((d) => d.trim()).length > 0 ? (
                <ol className="list-decimal pl-5 space-y-1 text-slate-900 leading-relaxed">
                  {minutes.decisions
                    .filter((d) => d.trim())
                    .map((dec, idx) => (
                      <li key={idx}>{dec}</li>
                    ))}
                </ol>
              ) : (
                <p className="text-slate-600 italic">
                  Rincian pembahasan dan hasil rapat tercatat pada lampiran Notulensi Rapat Kegiatan.
                </p>
              )}
            </div>

            {/* Kalimat Penutup Resmi */}
            <p className="text-xs leading-relaxed text-slate-900 text-justify mb-6 font-sans">
              Demikian Berita Acara Kegiatan ini dibuat dengan sesungguhnya berdasarkan data presensi elektronik dan catatan notulensi resmi, untuk dapat dipergunakan sebagaimana mestinya.
            </p>

            {/* Pengesahan 3 Kolom QR */}
            <div className="pt-4 w-full signature-block page-break-inside-avoid break-inside-avoid">
              <table className="w-full text-center text-xs font-sans border-none signature-table">
                <tbody>
                  <tr>
                    <td className="w-1/3 align-top px-2">
                      <p className="text-slate-700 font-semibold mb-1">Mengetahui,</p>
                      <DigitalSignatureBadge
                        signature={headmasterSig}
                        role="headmaster"
                        roleTitle="Kepala Sekolah"
                        signerName={schoolProfile.headmaster_name || 'Kepala Sekolah'}
                        signerNiy={schoolProfile.headmaster_niy}
                        schoolProfile={schoolProfile}
                        isPrintView={true}
                      />
                    </td>
                    <td className="w-1/3 align-top px-2">
                      <p className="text-slate-700 font-semibold mb-1">&nbsp;</p>
                      <DigitalSignatureBadge
                        signature={leaderSig}
                        role="leader"
                        roleTitle="Pimpinan Rapat"
                        signerName={currentMeeting.leader_name || 'Pimpinan Rapat'}
                        signerNiy={currentMeeting.leader_niy}
                        schoolProfile={schoolProfile}
                        isPrintView={true}
                      />
                    </td>
                    <td className="w-1/3 align-top px-2">
                      <p className="text-slate-700 font-semibold mb-1">
                        {schoolProfile.city || 'Kota'}, {formatIndonesianDateLong(currentMeeting.meeting_date)}
                      </p>
                      <DigitalSignatureBadge
                        signature={secretarySig}
                        role="secretary"
                        roleTitle="Notulis Rapat"
                        signerName={currentMeeting.secretary_name || 'Notulis Rapat'}
                        signerNiy={currentMeeting.secretary_niy}
                        schoolProfile={schoolProfile}
                        isPrintView={true}
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
            </td>
          </tr>
        )}

        {/* ================================================================= */}
        {/* BAGIAN 2: NOTULENSI, TINDAK LANJUT & FOTO DOKUMENTASI (BUNDLE)    */}
        {/* ================================================================= */}
        {docMode === 'bundle' && currentMeeting && minutes && (
          <tr className="block print:table-row print-wrapper-row">
            <td className="block print:table-cell p-0 border-none">
          <div className="page-break-after pt-8 print:pt-0 pb-8 print:pb-0 border-b-2 border-dashed border-slate-300 print:border-none space-y-5 font-sans">
            <div className="border-b-2 border-slate-800 pb-2.5 flex items-start justify-between gap-4">
              <div>
                <h2 className="text-sm font-black uppercase tracking-wide text-slate-900">
                  LAMPIRAN NOTULENSI, TINDAK LANJUT &amp; DOKUMENTASI
                </h2>
                <p className="text-xs text-slate-700 mt-0.5">
                  {currentMeeting.title} · {formatIndonesianDay(currentMeeting.meeting_date, 'AHAD')}, {formatIndonesianDateLong(currentMeeting.meeting_date)}
                </p>
              </div>
              <span className="text-xs font-mono font-bold text-slate-700 shrink-0">
                {minutes.minutes_number}
              </span>
            </div>

            {minutes.opening_notes.trim() && (
              <div className="text-xs space-y-1">
                <h4 className="font-bold uppercase text-[11px] text-slate-900">
                  I. Pembukaan &amp; Pengarahan Awal
                </h4>
                <p className="text-slate-800 leading-relaxed whitespace-pre-line">{minutes.opening_notes}</p>
              </div>
            )}

            <div className="text-xs space-y-2">
              <h4 className="font-bold uppercase text-[11px] text-slate-900">
                II. Jalannya Pembahasan Rapat
              </h4>
              <DiscussionOutlinePrint
                discussionItems={minutes.discussion_items}
                emptyText="Belum ada rincian bahasan tertulis di menu Notulensi Rapat."
              />
            </div>

            {minutes.action_items.filter((a) => a.task.trim()).length > 0 && (
              <div className="text-xs space-y-2 page-break-inside-avoid">
                <h4 className="font-bold uppercase text-[11px] text-slate-900">
                  III. Rencana Tindak Lanjut (PIC &amp; Tenggat)
                </h4>
                <table className="w-full border-collapse border border-slate-400 text-[11px]">
                  <thead>
                    <tr className="bg-slate-100 text-slate-900 font-bold">
                      <th className="border border-slate-400 py-1.5 px-2 w-10 text-center">No</th>
                      <th className="border border-slate-400 py-1.5 px-2.5 text-left">Uraian Tindak Lanjut</th>
                      <th className="border border-slate-400 py-1.5 px-2.5 text-left w-40">Penanggung Jawab</th>
                      <th className="border border-slate-400 py-1.5 px-2 text-center w-28">Tenggat</th>
                      <th className="border border-slate-400 py-1.5 px-2 text-center w-24">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {minutes.action_items
                      .filter((a) => a.task.trim())
                      .map((item, idx) => (
                        <tr key={item.id}>
                          <td className="border border-slate-300 py-1.5 px-2 text-center font-mono">
                            {idx + 1}
                          </td>
                          <td className="border border-slate-300 py-1.5 px-2.5">{item.task}</td>
                          <td className="border border-slate-300 py-1.5 px-2.5 font-semibold">
                            {item.pic_name || '-'}
                          </td>
                          <td className="border border-slate-300 py-1.5 px-2 text-center font-mono tabular-nums">
                            {item.due_date || '-'}
                          </td>
                          <td className="border border-slate-300 py-1.5 px-2 text-center font-semibold">
                            {getActionItemStatusLabel(item.status)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}

            {minutes.closing_notes.trim() && (
              <div className="text-xs space-y-1">
                <h4 className="font-bold uppercase text-[11px] text-slate-900">IV. Penutup</h4>
                <p className="text-slate-800 leading-relaxed whitespace-pre-line">{minutes.closing_notes}</p>
              </div>
            )}

            {minutes.documentation_photos.length > 0 && (
              <div className="text-xs space-y-2.5 pt-2">
                <h4 className="font-bold uppercase text-[11px] text-slate-900">
                  V. Lampiran Foto Dokumentasi Kegiatan ({minutes.documentation_photos.length} Foto)
                </h4>
                <div className="grid grid-cols-2 gap-3.5">
                  {minutes.documentation_photos.map((photo, idx) => (
                    <div
                      key={photo.id}
                      className="border border-slate-300 rounded-lg overflow-hidden bg-white page-break-inside-avoid break-inside-avoid"
                    >
                      <img
                        src={photo.data_url}
                        alt={photo.caption || `Foto Dokumentasi ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-48 object-cover"
                      />
                      <div className="p-2 text-[11px] text-slate-800 border-t border-slate-200">
                        <strong>Foto {idx + 1}:</strong> {photo.caption || 'Dokumentasi kegiatan rapat'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
            </td>
          </tr>
        )}

        {/* ================================================================= */}
        {/* BAGIAN 3: DAFTAR HADIR PESERTA KEGIATAN (BUNDLE / ATTENDANCE)     */}
        {/* ================================================================= */}
        {(docMode === 'bundle' || docMode === 'attendance') && (
            <tr className="block print:table-row print-wrapper-row">
              <td className={`block print:table-cell p-0 border-none ${docMode === 'bundle' ? 'pt-8 print:pt-0' : ''}`}>
        {/* 1. Official Foundation & School Letterhead (Kop Surat) */}
        <div className="border-b-4 border-double border-slate-900 pb-3 print:pb-2 mb-6 print:mb-3 text-center relative font-serif">
          {/* Logo */}
          <div className="absolute left-2 top-1 w-16 h-16 print:w-14 print:h-14 flex items-center justify-center font-bold text-xs text-blue-950 font-sans">
            {schoolProfile.logo_url ? (
              <img
                src={schoolProfile.logo_url}
                alt="Logo"
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="w-full h-full border border-slate-300 flex items-center justify-center text-slate-400">
                LOGO
              </div>
            )}
          </div>

          <div className="px-16">
            {/* BARIS 1: NAMA YAYASAN */}
            <h2 className="text-sm md:text-base font-black uppercase tracking-wider text-blue-950 leading-tight">
              {schoolProfile.foundation_name || 'YAYASAN PENDIDIKAN HARAPAN BANGSA'}
            </h2>

            {/* BARIS 2: NAMA SEKOLAH */}
            <h1 className="text-lg md:text-xl font-black uppercase tracking-tight text-slate-900 leading-tight mt-0.5">
              {schoolProfile.school_name || 'SMP HARAPAN BANGSA'}
            </h1>

            <p className="text-[11px] text-slate-700 font-sans mt-1">
              {schoolProfile.address || 'Jl. Ki Hajar Dewantara No. 45, Kompleks Yayasan'} · NPSN: {schoolProfile.npsn || '20104567'}
            </p>
            <p className="text-[10px] text-slate-600 font-sans">
              Telepon: {schoolProfile.phone || '-'} · Email: {schoolProfile.email || '-'} · Website: {schoolProfile.website || '-'}
            </p>
          </div>
        </div>

        {/* 2. Document Title & Metadata */}
        <div className="text-center space-y-1 print:space-y-0.5 mb-6 print:mb-2.5 font-sans">
          <h2 className="text-sm md:text-base font-black uppercase underline tracking-wider text-slate-900">
            DAFTAR HADIR PESERTA KEGIATAN
          </h2>
          <p className="text-xs font-bold text-slate-800">
            {currentMeeting?.title}
          </p>
        </div>

        {/* 3. Meeting Schedule Info Table */}
        <div className="bg-slate-50 p-4 print:p-2 rounded-lg border border-slate-200 mb-6 print:mb-2.5 font-sans text-xs space-y-2 print:bg-white print:border-slate-400">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 print:gap-2">
            <div>
              <span className="text-slate-600 block text-[10px] font-medium">Hari / Tanggal</span>
              <span className="font-bold text-slate-900">{currentMeeting?.meeting_date}</span>
            </div>
            <div>
              <span className="text-slate-600 block text-[10px] font-medium">Waktu</span>
              <span className="font-bold text-slate-900 font-mono">{currentMeeting?.start_time} - {currentMeeting?.end_time} WIB</span>
            </div>
            <div>
              <span className="text-slate-600 block text-[10px] font-medium">Tempat</span>
              <span className="font-bold text-slate-900">{currentMeeting?.room}</span>
            </div>
            <div>
              <span className="text-slate-600 block text-[10px] font-medium">Pimpinan Rapat</span>
              <span className="font-bold text-slate-900">{currentMeeting?.leader_name}</span>
            </div>
          </div>
        </div>

        {/* 4. Tabular Attendance Grid with NIY & Signature Columns */}
        <div className="mb-6 print:mb-2.5 overflow-x-auto print:overflow-visible report-table-wrapper">
          <table className="w-full text-left border-collapse border border-slate-400 text-xs font-sans">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-400 text-slate-900 font-bold uppercase text-[10px] tracking-wider text-center">
                <th className="py-2 print:py-1 px-2 border-r border-slate-400 w-10">No</th>
                <th className="py-2 print:py-1 px-3 border-r border-slate-400 text-left">Nama Pegawai</th>
                <th className="py-2 print:py-1 px-3 border-r border-slate-400 text-left">Jabatan</th>
                <th className="py-2 print:py-1 px-2 border-r border-slate-400 w-24">Jam Hadir</th>
                <th className="py-2 print:py-1 px-2 border-r border-slate-400 w-24">Status</th>
                <th className="py-2 print:py-1 px-3 border-slate-400 w-28 text-center">Verifikasi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-300">
              {activeTeachers.map((t, index) => {
                const att = attendanceMap.get(t.id);
                const isPresent = att && (att.status === 'hadir' || att.status === 'terlambat');
                const isAbsent = (att && att.status === 'alpa') || (!att && currentMeeting?.status === 'completed');

                return (
                  <tr key={t.id} className="hover:bg-slate-50/50 print:hover:bg-white page-break-inside-avoid">
                    <td className="py-2 print:py-1 px-2 text-center border-r border-slate-300 font-mono font-bold text-slate-900 tabular-nums">
                      {index + 1}
                    </td>

                    <td className="py-2 print:py-1 px-3 border-r border-slate-300">
                      <div className="font-bold text-slate-900 leading-tight">{t.name}</div>
                      <div className="text-[10px] text-slate-600 font-mono leading-tight">NIY: {t.niy || t.nip || '-'}</div>
                    </td>

                    <td className="py-2 print:py-1 px-3 border-r border-slate-300 text-slate-800 text-[11px]">
                      <div className="font-semibold text-slate-900 leading-tight">{t.role_title}</div>
                      <div className="text-[10px] text-slate-600 leading-tight">{t.rank_group}</div>
                    </td>

                    <td className="py-2 print:py-1 px-2 border-r border-slate-300 text-center font-mono font-bold text-slate-900 text-[11px] tabular-nums">
                      {att ? (
                        <span>{new Date(att.check_in_time).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                      ) : (
                        <span className="text-slate-400 font-normal">-</span>
                      )}
                    </td>

                    <td className="py-2 print:py-1 px-2 border-r border-slate-300 text-center text-[10px] font-bold">
                      {att ? (
                        <span
                          className={
                            att.status === 'hadir'
                              ? 'text-emerald-800'
                              : att.status === 'terlambat'
                              ? 'text-amber-800'
                              : att.status === 'alpa'
                              ? 'text-red-700'
                              : 'text-blue-800'
                          }
                        >
                          {att.status === 'alpa' ? 'TIDAK HADIR' : att.status.toUpperCase()}
                        </span>
                      ) : isAbsent ? (
                        <span className="text-red-700 font-bold">TIDAK HADIR</span>
                      ) : (
                        <span className="text-slate-400 font-normal">BELUM HADIR</span>
                      )}
                    </td>

                    <td className="py-1 print:py-0.5 px-3 border-slate-300 text-xs text-center">
                      {isPresent ? (
                        <div className="flex items-center justify-center gap-1.5 text-emerald-800 text-[10px]">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span className="font-mono font-bold">Verified</span>
                        </div>
                      ) : (
                        <span className="font-mono text-slate-400 font-bold text-xs">-</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* 5. Attendance Recapitulation Box */}
        <div className="bg-slate-50 p-4 print:px-0 print:py-1.5 rounded-lg print:rounded-none border border-slate-300 print:border-none mb-8 print:mb-2 font-sans text-xs print:bg-white recap-box page-break-inside-avoid break-inside-avoid">
          <h4 className="font-bold text-slate-900 mb-2 print:mb-1 uppercase text-[11px] tracking-wide">
            Rekapitulasi Kehadiran Peserta:
          </h4>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 print:gap-1.5 text-slate-800 font-medium">
            <div>
              Total Pegawai: <strong className="font-mono text-slate-900">{total}</strong> orang
            </div>
            <div>
              Hadir Tepat: <strong className="font-mono text-emerald-800 font-bold">{hadir}</strong> orang
            </div>
            <div>
              Terlambat: <strong className="font-mono text-amber-800 font-bold">{terlambat}</strong> orang
            </div>
            <div>
              Izin / Sakit: <strong className="font-mono text-blue-800 font-bold">{izin + sakit}</strong> orang
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span>Tidak Hadir: <strong className="font-mono text-red-700 font-bold">{tidakHadir}</strong> orang</span>
              {tidakHadir > 0 && (
                <button
                  type="button"
                  onClick={() => setIsAbsentModalOpen(true)}
                  className="no-print text-[10px] text-rose-700 font-bold underline hover:text-rose-900 cursor-pointer"
                  title="Kirim daftar pegawai tidak hadir ke grup WhatsApp"
                >
                  (Kirim ke Grup WA)
                </button>
              )}
            </div>
            <div>
              Persentase: <strong className="font-mono text-slate-900 font-bold">{rate}%</strong>
            </div>
          </div>
        </div>

        {/* 6. Formal Closing Signatures with Digital Signatures (QR Code Verifikasi Resmi) */}
        <div className="pt-6 print:pt-1 w-full signature-block page-break-inside-avoid break-inside-avoid">
          <table className="w-full text-center text-xs font-sans border-none signature-table">
            <tbody>
              <tr>
                {/* Kepala Sekolah */}
                <td className="w-1/3 align-top px-2">
                  <p className="text-slate-700 font-semibold mb-1 print:mb-0.5">Mengetahui,</p>
                  <DigitalSignatureBadge
                    signature={headmasterSig}
                    role="headmaster"
                    roleTitle="Kepala Sekolah"
                    signerName={schoolProfile.headmaster_name || 'Kepala Sekolah'}
                    signerNiy={schoolProfile.headmaster_niy}
                    schoolProfile={schoolProfile}
                    isPrintView={true}
                  />
                </td>

                {/* Pimpinan Rapat */}
                <td className="w-1/3 align-top px-2">
                  <p className="text-slate-700 font-semibold mb-1 print:mb-0.5">&nbsp;</p>
                  <DigitalSignatureBadge
                    signature={leaderSig}
                    role="leader"
                    roleTitle="Pimpinan Rapat"
                    signerName={currentMeeting?.leader_name || 'Pimpinan Rapat'}
                    signerNiy={currentMeeting?.leader_niy}
                    schoolProfile={schoolProfile}
                    isPrintView={true}
                  />
                </td>

                {/* Notulis Rapat */}
                <td className="w-1/3 align-top px-2">
                  <p className="text-slate-700 font-semibold mb-1 print:mb-0.5">
                    {schoolProfile.city || 'Kota'}, {currentMeeting?.meeting_date ? new Date(currentMeeting.meeting_date).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }) : new Date().toLocaleDateString('id-ID')}
                  </p>
                  <DigitalSignatureBadge
                    signature={secretarySig}
                    role="secretary"
                    roleTitle="Notulis Rapat"
                    signerName={currentMeeting?.secretary_name || 'Notulis Rapat'}
                    signerNiy={currentMeeting?.secretary_niy}
                    schoolProfile={schoolProfile}
                    isPrintView={true}
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
              </td>
            </tr>
        )}
          </tbody>
          {/* Ruang kosong di bagian bawah setiap halaman cetak agar konten & TTD tidak menimpa footer */}
          <tfoot className="hidden print:table-footer-group print-footer-reserve">
            <tr>
              <td className="p-0 border-none">
                <div className="h-[13mm]" aria-hidden="true" />
              </td>
            </tr>
          </tfoot>
        </table>

        {/* Official Document Print Footer */}
        <div className="mt-8 print:mt-0 pt-3 print:pt-1.5 border-t-2 border-slate-400 text-[9px] text-slate-800 flex justify-between items-center print-doc-footer page-break-inside-avoid break-inside-avoid">
          <div className="space-y-0.5">
            <div className="font-bold uppercase tracking-wider text-slate-900">
              dePresent — Sistem Manajemen Presensi &amp; Berita Acara Rapat Kedinasan
            </div>
            <div className="text-[8px] text-slate-600">
              {schoolProfile.school_name || 'SMP Muhammadiyah 1 Gombong'} • NPSN: {schoolProfile.npsn || '-'} • Dokumen Terverifikasi Sah
            </div>
          </div>
          <div className="text-right space-y-0.5">
            <div>
              Waktu Cetak: <span className="font-mono font-bold text-slate-900">{new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })} pukul {new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} WIB</span>
            </div>
            <div className="text-[8px] font-mono text-slate-600">
              Kode Dokumen: DEP-SPJ-{currentMeeting?.id?.slice(0, 8)?.toUpperCase()} • Dicetak Asli
            </div>
          </div>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* OFF-SCREEN A4 CAPTURE CONTAINERS FOR COMPRESSED JPEG PDF & WAHA       */}
      {/* ===================================================================== */}
      {currentMeeting && (
        <div className="fixed -left-[10000px] top-0 pointer-events-none opacity-100" aria-hidden="true">
          {/* Page A: Berita Acara Kegiatan A4 */}
          <div
            ref={baExportRef}
            className="infographic-light-card bg-white text-slate-900 w-[794px] min-h-[1123px] p-[46px] flex flex-col font-sans"
          >
            <div className="space-y-4">
              <div className="border-b-4 border-double border-slate-900 pb-3 text-center relative font-serif">
                <div className="absolute left-0 top-0 w-16 h-16 flex items-center justify-center">
                  {schoolProfile.logo_url ? (
                    <img src={schoolProfile.logo_url} alt="Logo" referrerPolicy="no-referrer" className="w-full h-full object-contain" />
                  ) : null}
                </div>
                <div className="px-20">
                  <h2 className="text-sm font-black uppercase tracking-wider text-blue-950 leading-tight">
                    {schoolProfile.foundation_name || 'YAYASAN PENDIDIKAN'}
                  </h2>
                  <h1 className="text-lg font-black uppercase tracking-tight text-slate-900 leading-tight mt-0.5">
                    {schoolProfile.school_name || 'SEKOLAH'}
                  </h1>
                  <p className="text-[11px] text-slate-700 font-sans mt-1">
                    {schoolProfile.address} · NPSN: {schoolProfile.npsn}
                  </p>
                  <p className="text-[10px] text-slate-600 font-sans">
                    Telp: {schoolProfile.phone} · Email: {schoolProfile.email}
                  </p>
                </div>
              </div>

              <div className="text-center space-y-1">
                <h2 className="text-base font-black uppercase underline tracking-wider text-slate-900">
                  BERITA ACARA KEGIATAN
                </h2>
                <p className="text-xs font-mono font-bold text-slate-700">
                  Nomor: {minutes?.minutes_number || buildDefaultMinutesNumber(currentMeeting)}
                </p>
              </div>

              <p className="text-xs leading-relaxed text-slate-900 text-justify">
                {formatBeritaAcaraOpeningNarrative(currentMeeting, schoolProfile)}
              </p>

              <div className="border border-slate-300 rounded-lg p-3 text-xs bg-slate-50 grid grid-cols-2 gap-2.5">
                <div><span className="text-slate-500 text-[10px] block">Agenda</span><strong>{currentMeeting.title}</strong></div>
                <div><span className="text-slate-500 text-[10px] block">Waktu &amp; Ruang</span><strong>{currentMeeting.start_time.slice(0, 5)}–{currentMeeting.end_time.slice(0, 5)} WIB · {currentMeeting.room}</strong></div>
                <div><span className="text-slate-500 text-[10px] block">Pimpinan Rapat</span><strong>{currentMeeting.leader_name}</strong></div>
                <div><span className="text-slate-500 text-[10px] block">Notulis Rapat</span><strong>{currentMeeting.secretary_name || '-'}</strong></div>
              </div>

              <div className="space-y-1.5 text-xs">
                <h4 className="font-bold uppercase text-[11px] text-slate-900">I. Rekapitulasi Kehadiran Peserta</h4>
                <table className="w-full border-collapse border border-slate-400 text-center">
                  <thead>
                    <tr className="bg-slate-100 text-[10px] font-bold uppercase">
                      <th className="border border-slate-400 py-1 px-2">Total</th>
                      <th className="border border-slate-400 py-1 px-2">Hadir Tepat</th>
                      <th className="border border-slate-400 py-1 px-2">Terlambat</th>
                      <th className="border border-slate-400 py-1 px-2">Izin/Sakit</th>
                      <th className="border border-slate-400 py-1 px-2">Tidak Hadir</th>
                      <th className="border border-slate-400 py-1 px-2">Persentase</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono font-bold">
                    <tr>
                      <td className="border border-slate-300 py-1.5 px-2">{total}</td>
                      <td className="border border-slate-300 py-1.5 px-2 text-emerald-800">{hadir}</td>
                      <td className="border border-slate-300 py-1.5 px-2 text-amber-800">{terlambat}</td>
                      <td className="border border-slate-300 py-1.5 px-2 text-blue-800">{izin + sakit}</td>
                      <td className="border border-slate-300 py-1.5 px-2 text-rose-700">{tidakHadir}</td>
                      <td className="border border-slate-300 py-1.5 px-2">{rate}%</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="space-y-1.5 text-xs">
                <h4 className="font-bold uppercase text-[11px] text-slate-900">II. Pokok-Pokok Keputusan Kegiatan</h4>
                {minutes && minutes.decisions.filter((d) => d.trim()).length > 0 ? (
                  <ol className="list-decimal pl-5 space-y-1 leading-relaxed">
                    {minutes.decisions.filter((d) => d.trim()).map((d, idx) => (
                      <li key={idx}>{d}</li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-slate-600 italic">Rincian pembahasan tercatat pada lampiran Notulensi Rapat.</p>
                )}
              </div>

              <p className="text-xs leading-relaxed text-justify">
                Demikian Berita Acara Kegiatan ini dibuat dengan sesungguhnya untuk dipergunakan sebagaimana mestinya.
              </p>

              {/* E-Sign 3 Kolom Menempel Langsung Setelah Penutup */}
              <div className="mt-6 pt-4">
                <table className="w-full text-center text-xs">
                  <tbody>
                    <tr>
                      <td className="w-1/3 align-top px-2">
                        <p className="text-slate-700 font-semibold mb-1">Mengetahui,</p>
                        <DigitalSignatureBadge signature={headmasterSig} role="headmaster" roleTitle="Kepala Sekolah" signerName={schoolProfile.headmaster_name || 'Kepala Sekolah'} signerNiy={schoolProfile.headmaster_niy} schoolProfile={schoolProfile} isPrintView={true} />
                      </td>
                      <td className="w-1/3 align-top px-2">
                        <p className="text-slate-700 font-semibold mb-1">&nbsp;</p>
                        <DigitalSignatureBadge signature={leaderSig} role="leader" roleTitle="Pimpinan Rapat" signerName={currentMeeting.leader_name || 'Pimpinan Rapat'} signerNiy={currentMeeting.leader_niy} schoolProfile={schoolProfile} isPrintView={true} />
                      </td>
                      <td className="w-1/3 align-top px-2">
                        <p className="text-slate-700 font-semibold mb-1">{schoolProfile.city || 'Kota'}, {formatIndonesianDateLong(currentMeeting.meeting_date)}</p>
                        <DigitalSignatureBadge signature={secretarySig} role="secretary" roleTitle="Notulis Rapat" signerName={currentMeeting.secretary_name || 'Notulis Rapat'} signerNiy={currentMeeting.secretary_niy} schoolProfile={schoolProfile} isPrintView={true} />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Footer Sistem Baku */}
            <div className="mt-auto pt-4">
              <div className="pt-2 border-t-2 border-slate-400 text-[9px] text-slate-700 flex justify-between items-center">
                <div className="space-y-0.5">
                  <div className="font-bold uppercase tracking-wider text-slate-900">
                    dePresent — Sistem Manajemen Presensi &amp; Berita Acara Rapat Kedinasan
                  </div>
                  <div className="text-[8px] text-slate-600">
                    {schoolProfile.school_name || 'SMP Muhammadiyah 1 Gombong'} • NPSN: {schoolProfile.npsn || '-'} • Dokumen Terverifikasi Sah
                  </div>
                </div>
                <div className="text-right space-y-0.5">
                  <div>
                    Waktu Cetak: <span className="font-mono font-bold text-slate-900">{new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })} pukul {new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} WIB</span>
                  </div>
                  <div className="text-[8px] font-mono text-slate-600">
                    Kode Dokumen: DEP-SPJ-{currentMeeting.id.slice(0, 8).toUpperCase()} • Dicetak Asli
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Page B: Ringkasan Notulensi & Tindak Lanjut A4 */}
          {minutes && (
            <div
              ref={minutesExportRef}
              className="infographic-light-card bg-white text-slate-900 w-[794px] min-h-[1123px] p-[46px] flex flex-col font-sans"
            >
              <div className="space-y-4 text-xs">
                <div className="border-b-2 border-slate-800 pb-2 flex items-start justify-between">
                  <div>
                    <h2 className="text-sm font-black uppercase text-slate-900">RINGKASAN NOTULENSI &amp; TINDAK LANJUT</h2>
                    <p className="text-slate-600">{currentMeeting.title} · {formatIndonesianDateLong(currentMeeting.meeting_date)}</p>
                  </div>
                  <span className="font-mono text-slate-700">{minutes.minutes_number}</span>
                </div>

                {minutes.opening_notes.trim() && (
                  <div className="space-y-1">
                    <h4 className="font-bold uppercase text-[11px]">I. Pembukaan</h4>
                    <p className="leading-relaxed whitespace-pre-line">{minutes.opening_notes}</p>
                  </div>
                )}

                <div className="space-y-1.5">
                  <h4 className="font-bold uppercase text-[11px]">II. Jalannya Pembahasan</h4>
                  <DiscussionOutlinePrint
                    discussionItems={minutes.discussion_items}
                    emptyText="Tidak ada catatan pembahasan tambahan."
                  />
                </div>

                {minutes.action_items.filter((a) => a.task.trim()).length > 0 && (
                  <div className="space-y-1.5">
                    <h4 className="font-bold uppercase text-[11px]">III. Tabel Tindak Lanjut (PIC &amp; Tenggat)</h4>
                    <table className="w-full border-collapse border border-slate-400 text-[11px]">
                      <thead>
                        <tr className="bg-slate-100 font-bold">
                          <th className="border border-slate-400 py-1 px-2 w-8 text-center">No</th>
                          <th className="border border-slate-400 py-1 px-2 text-left">Uraian Tugas</th>
                          <th className="border border-slate-400 py-1 px-2 text-left w-36">PIC</th>
                          <th className="border border-slate-400 py-1 px-2 text-center w-24">Tenggat</th>
                          <th className="border border-slate-400 py-1 px-2 text-center w-24">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {minutes.action_items.filter((a) => a.task.trim()).map((item, idx) => (
                          <tr key={item.id}>
                            <td className="border border-slate-300 py-1 px-2 text-center font-mono">{idx + 1}</td>
                            <td className="border border-slate-300 py-1 px-2">{item.task}</td>
                            <td className="border border-slate-300 py-1 px-2 font-semibold">{item.pic_name || '-'}</td>
                            <td className="border border-slate-300 py-1 px-2 text-center font-mono">{item.due_date || '-'}</td>
                            <td className="border border-slate-300 py-1 px-2 text-center">{getActionItemStatusLabel(item.status)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {minutes.closing_notes.trim() && (
                  <div className="space-y-1">
                    <h4 className="font-bold uppercase text-[11px]">IV. Penutup</h4>
                    <p className="leading-relaxed whitespace-pre-line">{minutes.closing_notes}</p>
                  </div>
                )}
              </div>

              <div className="mt-auto pt-4">
                <div className="pt-2 border-t-2 border-slate-400 text-[9px] text-slate-700 flex justify-between items-center">
                  <div className="space-y-0.5">
                    <div className="font-bold uppercase tracking-wider text-slate-900">
                      dePresent — Sistem Manajemen Presensi &amp; Berita Acara Rapat Kedinasan
                    </div>
                    <div className="text-[8px] text-slate-600">
                      {schoolProfile.school_name || 'SMP Muhammadiyah 1 Gombong'} • NPSN: {schoolProfile.npsn || '-'} • Ringkasan Notulensi Kegiatan
                    </div>
                  </div>
                  <div className="text-right space-y-0.5">
                    <div>
                      Waktu Cetak: <span className="font-mono font-bold text-slate-900">{new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })} pukul {new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} WIB</span>
                    </div>
                    <div className="text-[8px] font-mono text-slate-600">
                      Kode Dokumen: DEP-SPJ-{currentMeeting.id.slice(0, 8).toUpperCase()} • Dicetak Asli
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Page C: Lampiran Foto Dokumentasi A4 */}
          {minutes && minutes.documentation_photos.length > 0 && (
            <div
              ref={photosExportRef}
              className="infographic-light-card bg-white text-slate-900 w-[794px] min-h-[1123px] p-[46px] flex flex-col font-sans"
            >
              <div className="space-y-4">
                <div className="border-b-2 border-slate-800 pb-2 flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-black uppercase text-slate-900">LAMPIRAN FOTO DOKUMENTASI KEGIATAN</h2>
                    <p className="text-xs text-slate-600">{currentMeeting.title} · {formatIndonesianDateLong(currentMeeting.meeting_date)}</p>
                  </div>
                  <span className="text-xs font-mono text-slate-600">{minutes.minutes_number}</span>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  {minutes.documentation_photos.map((photo, idx) => (
                    <div key={photo.id} className="border border-slate-300 rounded-lg overflow-hidden bg-white">
                      <img src={photo.data_url} alt={photo.caption || `Foto ${idx + 1}`} referrerPolicy="no-referrer" className="w-full h-56 object-cover" />
                      <div className="p-2 text-[11px] text-slate-800 border-t border-slate-200">
                        <strong>Foto {idx + 1}:</strong> {photo.caption || 'Dokumentasi kegiatan rapat'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-auto pt-4">
                <div className="pt-2 border-t-2 border-slate-400 text-[9px] text-slate-700 flex justify-between items-center">
                  <div className="space-y-0.5">
                    <div className="font-bold uppercase tracking-wider text-slate-900">
                      dePresent — Sistem Manajemen Presensi &amp; Berita Acara Rapat Kedinasan
                    </div>
                    <div className="text-[8px] text-slate-600">
                      {schoolProfile.school_name || 'SMP Muhammadiyah 1 Gombong'} • NPSN: {schoolProfile.npsn || '-'} • {minutes.documentation_photos.length} Foto Terlampir
                    </div>
                  </div>
                  <div className="text-right space-y-0.5">
                    <div>
                      Waktu Cetak: <span className="font-mono font-bold text-slate-900">{new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })} pukul {new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} WIB</span>
                    </div>
                    <div className="text-[8px] font-mono text-slate-600">
                      Kode Dokumen: DEP-SPJ-{currentMeeting.id.slice(0, 8).toUpperCase()} • Dicetak Asli
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Page D+: Daftar Hadir Peserta Kegiatan A4 (Paginated cleanly) */}
          {attendancePages.map((pageTeachers, pageIdx) => {
            const startOffset =
              pageIdx === 0 ? 0 : 16 + (pageIdx - 1) * 22;
            const isLastPage = pageIdx === attendancePages.length - 1;

            return (
              <div
                key={`att-page-${pageIdx}`}
                ref={(el) => {
                  attendanceExportRefs.current[pageIdx] = el;
                }}
                className="infographic-light-card bg-white text-slate-900 w-[794px] min-h-[1123px] p-[46px] flex flex-col font-sans"
              >
                <div className="space-y-4">
                  {pageIdx === 0 ? (
                    <>
                      <div className="border-b-4 border-double border-slate-900 pb-3 text-center relative font-serif">
                        <div className="absolute left-0 top-0 w-14 h-14 flex items-center justify-center">
                          {schoolProfile.logo_url ? (
                            <img src={schoolProfile.logo_url} alt="Logo" referrerPolicy="no-referrer" className="w-full h-full object-contain" />
                          ) : null}
                        </div>
                        <div className="px-20">
                          <h2 className="text-sm font-black uppercase text-blue-950 leading-tight">{schoolProfile.foundation_name || 'YAYASAN PENDIDIKAN'}</h2>
                          <h1 className="text-lg font-black uppercase text-slate-900 leading-tight mt-0.5">{schoolProfile.school_name || 'SEKOLAH'}</h1>
                          <p className="text-[10.5px] text-slate-700 font-sans mt-0.5">{schoolProfile.address} · NPSN: {schoolProfile.npsn}</p>
                        </div>
                      </div>
                      <div className="text-center space-y-0.5">
                        <h2 className="text-sm font-black uppercase underline tracking-wider text-slate-900">DAFTAR HADIR PESERTA KEGIATAN</h2>
                        <p className="text-xs font-bold text-slate-800">{currentMeeting.title}</p>
                        <p className="text-[11px] text-slate-600">{formatIndonesianDay(currentMeeting.meeting_date, 'AHAD')}, {formatIndonesianDateLong(currentMeeting.meeting_date)} · {currentMeeting.start_time.slice(0, 5)}–{currentMeeting.end_time.slice(0, 5)} WIB · {currentMeeting.room}</p>
                      </div>
                    </>
                  ) : (
                    <div className="border-b-2 border-slate-800 pb-2 flex items-center justify-between text-xs">
                      <span className="font-bold uppercase">Lanjutan Daftar Hadir Peserta — {currentMeeting.title}</span>
                      <span className="font-mono text-slate-600">Halaman {pageIdx + 1}</span>
                    </div>
                  )}

                  <table className="w-full text-left border-collapse border border-slate-400 text-[11px]">
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-400 text-slate-900 font-bold uppercase text-[10px] text-center">
                        <th className="py-1.5 px-2 border-r border-slate-400 w-9">No</th>
                        <th className="py-1.5 px-2.5 border-r border-slate-400 text-left">Nama Pegawai</th>
                        <th className="py-1.5 px-2.5 border-r border-slate-400 text-left">Jabatan</th>
                        <th className="py-1.5 px-2 border-r border-slate-400 w-20">Jam Hadir</th>
                        <th className="py-1.5 px-2 border-r border-slate-400 w-24">Status</th>
                        <th className="py-1.5 px-2 w-20 text-center">Verifikasi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-300">
                      {pageTeachers.map((t, idx) => {
                        const att = attendanceMap.get(t.id);
                        const isPresent = att && (att.status === 'hadir' || att.status === 'terlambat');
                        const isAbsent = (att && att.status === 'alpa') || (!att && currentMeeting.status === 'completed');
                        return (
                          <tr key={t.id}>
                            <td className="py-1.5 px-2 text-center border-r border-slate-300 font-mono font-bold">{startOffset + idx + 1}</td>
                            <td className="py-1.5 px-2.5 border-r border-slate-300">
                              <div className="font-bold leading-tight">{t.name}</div>
                              <div className="text-[9.5px] text-slate-600 font-mono">NIY: {t.niy || t.nip || '-'}</div>
                            </td>
                            <td className="py-1.5 px-2.5 border-r border-slate-300 text-[10.5px]">{t.role_title}</td>
                            <td className="py-1.5 px-2 border-r border-slate-300 text-center font-mono text-[10.5px]">
                              {att ? new Date(att.check_in_time).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '-'}
                            </td>
                            <td className="py-1.5 px-2 border-r border-slate-300 text-center text-[10px] font-bold">
                              {att ? (att.status === 'alpa' ? 'TIDAK HADIR' : att.status.toUpperCase()) : isAbsent ? 'TIDAK HADIR' : 'BELUM HADIR'}
                            </td>
                            <td className="py-1.5 px-2 text-center text-[10px] font-mono font-bold text-emerald-800">
                              {isPresent ? 'Verified' : '-'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>

                  {isLastPage && (
                    <div className="p-3 rounded-lg border border-slate-300 bg-slate-50 text-[11px] font-mono">
                      Rekapitulasi: Total {total} · Hadir {hadir} · Terlambat {terlambat} · Izin/Sakit {izin + sakit} · Tidak Hadir {tidakHadir} · Persentase {rate}%
                    </div>
                  )}

                  {isLastPage && (
                    <div className="mt-6 pt-4">
                      <table className="w-full text-center text-xs">
                        <tbody>
                          <tr>
                            <td className="w-1/3 align-top px-2">
                              <p className="text-slate-700 font-semibold mb-1">Mengetahui,</p>
                              <DigitalSignatureBadge signature={headmasterSig} role="headmaster" roleTitle="Kepala Sekolah" signerName={schoolProfile.headmaster_name || 'Kepala Sekolah'} signerNiy={schoolProfile.headmaster_niy} schoolProfile={schoolProfile} isPrintView={true} />
                            </td>
                            <td className="w-1/3 align-top px-2">
                              <p className="text-slate-700 font-semibold mb-1">&nbsp;</p>
                              <DigitalSignatureBadge signature={leaderSig} role="leader" roleTitle="Pimpinan Rapat" signerName={currentMeeting.leader_name || 'Pimpinan Rapat'} signerNiy={currentMeeting.leader_niy} schoolProfile={schoolProfile} isPrintView={true} />
                            </td>
                            <td className="w-1/3 align-top px-2">
                              <p className="text-slate-700 font-semibold mb-1">{schoolProfile.city || 'Kota'}, {formatIndonesianDateLong(currentMeeting.meeting_date)}</p>
                              <DigitalSignatureBadge signature={secretarySig} role="secretary" roleTitle="Notulis Rapat" signerName={currentMeeting.secretary_name || 'Notulis Rapat'} signerNiy={currentMeeting.secretary_niy} schoolProfile={schoolProfile} isPrintView={true} />
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Footer Sistem Baku */}
                <div className="mt-auto pt-4">
                  <div className="pt-2 border-t-2 border-slate-400 text-[9px] text-slate-700 flex justify-between items-center">
                    <div className="space-y-0.5">
                      <div className="font-bold uppercase tracking-wider text-slate-900">
                        dePresent — Sistem Manajemen Presensi &amp; Berita Acara Rapat Kedinasan
                      </div>
                      <div className="text-[8px] text-slate-600">
                        {schoolProfile.school_name || 'SMP Muhammadiyah 1 Gombong'} • NPSN: {schoolProfile.npsn || '-'} • {!isLastPage ? `Bersambung ke halaman ${pageIdx + 2}` : 'Daftar Hadir Peserta Resmi'}
                      </div>
                    </div>
                    <div className="text-right space-y-0.5">
                      <div>
                        Waktu Cetak: <span className="font-mono font-bold text-slate-900">{new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })} pukul {new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} WIB</span>
                      </div>
                      <div className="text-[8px] font-mono text-slate-600">
                        Kode Dokumen: DEP-SPJ-{currentMeeting.id.slice(0, 8).toUpperCase()} • Dicetak Asli
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL KIRIM BERITA ACARA KE GRUP WHATSAPP (WAHA) */}
      {isWahaBundleOpen && currentMeeting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 dark:bg-black/80 backdrop-blur-xs no-print">
          <div className="bg-white dark:bg-[#072b2f] border border-slate-200 dark:border-[#0f4950] rounded-xl shadow-2xl max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-[#0f4950] flex items-center justify-between bg-slate-50 dark:bg-[#031e21]">
              <div className="flex items-center gap-2">
                <Send className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Kirim Berita Acara &amp; Ringkasan Laporan (WAHA)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsWahaBundleOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-teal-100 mb-1.5">
                  Pilih Grup WhatsApp Tujuan
                </label>
                {wahaGroups.length > 0 ? (
                  <select
                    value={selectedWahaGroupId}
                    onChange={(e) => setSelectedWahaGroupId(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-teal-500"
                  >
                    {wahaGroups.map((g) => (
                      <option key={g.id} value={g.group_id}>
                        {g.name} ({g.group_id})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={selectedWahaGroupId}
                    onChange={(e) => setSelectedWahaGroupId(e.target.value)}
                    placeholder="120363024823924@g.us"
                    className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-teal-500"
                  />
                )}
              </div>

              <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#031e21] border border-slate-200 dark:border-[#0f4950] flex items-center gap-2 text-slate-700 dark:text-teal-200">
                <ImageIcon className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                <span>
                  Lembar resmi <strong>Berita Acara Kegiatan</strong> (beserta QR verifikasi jika sudah disahkan) dilampirkan otomatis sebagai gambar.
                </span>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-teal-100 mb-1.5">
                  Pratinjau &amp; Edit Pesan WhatsApp
                </label>
                <textarea
                  rows={8}
                  value={wahaBundleMessage}
                  onChange={(e) => setWahaBundleMessage(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-teal-50 focus:outline-hidden focus:ring-2 focus:ring-teal-500 leading-relaxed"
                />
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 dark:border-[#0f4950] bg-slate-50 dark:bg-[#031e21] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsWahaBundleOpen(false)}
                className="px-4 py-2 rounded-lg bg-white dark:bg-[#072b2f] border border-slate-300 dark:border-[#0f4950] text-xs font-semibold text-slate-700 dark:text-teal-100 hover:bg-slate-100 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isSendingBundleWaha}
                onClick={handleSendBundleWaha}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{isSendingBundleWaha ? 'Mengirim...' : 'Kirim Sekarang'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL KIRIM DAFTAR PEGAWAI TIDAK HADIR KE GRUP WA (INFOGRAFIS GAMBAR + TEKS REKAP) */}
      {currentMeeting && (
        <AbsentTeachersModal
          isOpen={isAbsentModalOpen}
          onClose={() => setIsAbsentModalOpen(false)}
          currentMeeting={currentMeeting}
          teachers={activeTeachers}
          attendances={meetingAttendances}
          schoolProfile={schoolProfile}
        />
      )}
    </div>
  );
};
