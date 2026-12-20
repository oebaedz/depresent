import React, { useEffect, useMemo, useRef, useState } from 'react';
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Mail,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  DocumentSignature,
  InvitationLetterDraft,
  InvitationRecipientMode,
  Meeting,
  SchoolProfile,
  Teacher,
  WahaGroup,
} from '../types';
import { sortTeachersStructuralFirst } from '../lib/teacherGroups';
import {
  addWahaGroup,
  ensureMeetingSignatures,
  getCachedDocumentSignatures,
  getWahaGroups,
  sortMeetingsClosestFirst,
} from '../lib/storage';
import {
  DEFAULT_INVITATION_LETTER_TEMPLATE,
  LETTER_BODY_FONT,
  buildDefaultDraftForMeeting,
  fetchDefaultInvitationLetterTemplateFromDb,
  fetchInvitationLetterDraftFromDb,
  formatIndonesianDateLong,
  formatIndonesianDay,
  getCachedInvitationLetterDraft,
  getDefaultLetterNumber,
  inferCollectiveRecipientLabel,
  saveDefaultInvitationLetterTemplate,
  saveInvitationLetterDraft,
} from '../lib/invitationLetter';
import { captureElementAsJpeg, captureElementAsPng } from '../lib/infographicExport';
import { invokeWahaNotification } from '../lib/waha';
import { buildRootPublicUrl } from '../lib/router';

interface InvitationLettersViewProps {
  meetings: Meeting[];
  teachers: Teacher[];
  schoolProfile: SchoolProfile;
  selectedMeetingId?: string;
  onSelectMeetingId?: (id: string) => void;
  onRefreshMeetings: () => void;
}

export const InvitationLettersView: React.FC<InvitationLettersViewProps> = ({
  meetings,
  teachers,
  schoolProfile,
  selectedMeetingId: propSelectedMeetingId,
  onSelectMeetingId,
}) => {
  const sortedMeetingsList = useMemo(() => sortMeetingsClosestFirst(meetings), [meetings]);
  const [localSelectedMeetingId, setLocalSelectedMeetingId] = useState<string>(
    () => propSelectedMeetingId || sortedMeetingsList[0]?.id || meetings[0]?.id || ''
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

  const currentMeeting = useMemo(
    () => meetings.find((m) => m.id === selectedMeetingId) || sortedMeetingsList[0] || meetings[0],
    [meetings, selectedMeetingId, sortedMeetingsList]
  );

  const meetingTeachers = useMemo(() => {
    if (!currentMeeting) return [];
    const isCustom =
      currentMeeting.target_type === 'custom' &&
      Array.isArray(currentMeeting.invited_teacher_ids) &&
      currentMeeting.invited_teacher_ids.length > 0;

    const filtered = teachers.filter((t) => {
      if (!t.is_active) return false;
      if (isCustom) return currentMeeting.invited_teacher_ids!.includes(t.id);
      return true;
    });
    return sortTeachersStructuralFirst(filtered);
  }, [currentMeeting, teachers]);

  const [draft, setDraft] = useState<InvitationLetterDraft>(() => {
    if (currentMeeting) {
      return getCachedInvitationLetterDraft(currentMeeting, meetingTeachers, teachers);
    }
    return {
      meeting_id: '',
      letter_number: getDefaultLetterNumber(),
      dispatch_date: new Date().toISOString().split('T')[0],
      recipient_mode: 'collective',
      collective_recipient_label: 'Seluruh Dewan Guru',
      attached_recipient_label: 'Dewan Guru Terlampir',
      attachment_text: '-----0-----',
      subject_text: DEFAULT_INVITATION_LETTER_TEMPLATE.subject_text,
      opening_greeting: DEFAULT_INVITATION_LETTER_TEMPLATE.opening_greeting,
      opening_paragraph: DEFAULT_INVITATION_LETTER_TEMPLATE.opening_paragraph,
      invitation_lead_paragraph: DEFAULT_INVITATION_LETTER_TEMPLATE.invitation_lead_paragraph,
      time_display_mode: DEFAULT_INVITATION_LETTER_TEMPLATE.time_display_mode,
      sunday_label: DEFAULT_INVITATION_LETTER_TEMPLATE.sunday_label,
      closing_paragraph: DEFAULT_INVITATION_LETTER_TEMPLATE.closing_paragraph,
      closing_greeting: DEFAULT_INVITATION_LETTER_TEMPLATE.closing_greeting,
      footnote_note: '',
    };
  });

  const hasHydratedDraftRef = useRef(false);

  // Load saved default template + meeting letter draft from DB when meeting changes
  useEffect(() => {
    if (!currentMeeting) return;
    let isMounted = true;
    hasHydratedDraftRef.current = false;
    setDraft(getCachedInvitationLetterDraft(currentMeeting, meetingTeachers, teachers));

    fetchDefaultInvitationLetterTemplateFromDb()
      .then(() => fetchInvitationLetterDraftFromDb(currentMeeting, meetingTeachers, teachers))
      .then((loadedDraft) => {
        if (isMounted) {
          setDraft(loadedDraft);
          setTimeout(() => {
            if (isMounted) hasHydratedDraftRef.current = true;
          }, 50);
        }
      })
      .catch(() => {
        if (isMounted) hasHydratedDraftRef.current = true;
      });

    return () => {
      isMounted = false;
    };
  }, [currentMeeting?.id, currentMeeting?.letter_number, currentMeeting?.letter_date]);

  // Digital Signature for Invitation Letter (1-step Headmaster approval)
  const [signatures, setSignatures] = useState<DocumentSignature[]>(() =>
    currentMeeting ? getCachedDocumentSignatures(currentMeeting.id) : []
  );
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  useEffect(() => {
    if (!currentMeeting) return;
    let isMounted = true;
    ensureMeetingSignatures(currentMeeting, schoolProfile, meetingTeachers)
      .then((sigs) => {
        if (isMounted) setSignatures(sigs);
      })
      .catch(() => {});
    return () => {
      isMounted = false;
    };
  }, [currentMeeting?.id, schoolProfile.headmaster_name, schoolProfile.headmaster_phone]);

  const letterHeadSig = useMemo(
    () =>
      signatures.find(
        (s) => s.document_type === 'invitation_letter' && s.signer_role === 'headmaster'
      ),
    [signatures]
  );

  const isLetterSigned = letterHeadSig?.status === 'signed';

  const verificationUrl = useMemo(() => {
    if (typeof window === 'undefined' || !letterHeadSig?.verification_code) return '';
    return buildRootPublicUrl(
      `verify=${encodeURIComponent(letterHeadSig.verification_code)}&meeting=${letterHeadSig.meeting_id}`
    );
  }, [letterHeadSig]);

  useEffect(() => {
    if (isLetterSigned && letterHeadSig?.verification_code) {
      const targetUrl =
        verificationUrl ||
        `https://depresent.verify/?code=${encodeURIComponent(letterHeadSig.verification_code)}`;
      QRCode.toDataURL(targetUrl, {
        width: 180,
        margin: 1,
        color: { dark: '#0f172a', light: '#ffffff' },
        errorCorrectionLevel: 'M',
      })
        .then((url) => setQrDataUrl(url))
        .catch(() => setQrDataUrl(''));
    } else {
      setQrDataUrl('');
    }
  }, [isLetterSigned, letterHeadSig?.verification_code, verificationUrl]);

  // Refs for A4 capture (PNG / PDF)
  const page1Ref = useRef<HTMLDivElement>(null);
  const page2Ref = useRef<HTMLDivElement>(null);
  const targetInputRef = useRef<HTMLInputElement>(null);

  // Action states
  const [toast, setToast] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(
    null
  );
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [autoSaveLabel, setAutoSaveLabel] = useState<'saved' | 'saving'>('saved');
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);
  const [isSendingHeadmasterWa, setIsSendingHeadmasterWa] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isSendingGroupImage, setIsSendingGroupImage] = useState(false);
  const [sendProgressText, setSendProgressText] = useState<string | null>(null);

  // Auto-save debounced draft redaksi surat saat pengguna mengedit
  useEffect(() => {
    if (!currentMeeting || !draft.meeting_id || !hasHydratedDraftRef.current) return;
    setAutoSaveLabel('saving');
    const timer = setTimeout(() => {
      saveInvitationLetterDraft(draft)
        .then(() => setAutoSaveLabel('saved'))
        .catch(() => setAutoSaveLabel('saved'));
    }, 600);
    return () => clearTimeout(timer);
  }, [draft, currentMeeting?.id]);

  // WAHA Group selector state (same DB-backed list as group recap modals)
  const [savedGroups, setSavedGroups] = useState<WahaGroup[]>(() => getWahaGroups(schoolProfile));
  const [targetGroup, setTargetGroup] = useState<string>(() => {
    const groups = getWahaGroups(schoolProfile);
    return (
      groups.find((g) => g.is_default)?.group_id ||
      groups[0]?.group_id ||
      schoolProfile.waha_group_id ||
      ''
    );
  });
  const [showSaveGroupForm, setShowSaveGroupForm] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [isSavingGroup, setIsSavingGroup] = useState(false);

  const buildDefaultGroupCaption = () => {
    if (!currentMeeting) return '';
    const recipientText =
      draft.recipient_mode === 'attached'
        ? `${draft.attached_recipient_label || 'Dewan Guru Terlampir'} (${meetingTeachers.length} orang terlampir)`
        : draft.collective_recipient_label || 'Seluruh Dewan Guru';

    return (
      `📩 *SURAT UNDANGAN KEDINASAN RESMI*\n` +
      `*${schoolProfile.school_name || 'SMP'}*\n\n` +
      `• Nomor: \`${draft.letter_number}\`\n` +
      `• Perihal: *${draft.subject_text}*\n` +
      `• Kepada Yth.: *${recipientText}*\n` +
      `• Hari/Tanggal: ${formatIndonesianDay(currentMeeting.meeting_date, draft.sunday_label)}, ${formatIndonesianDateLong(currentMeeting.meeting_date)}\n` +
      `• Waktu: ${
        draft.time_display_mode === 'range'
          ? `${currentMeeting.start_time.slice(0, 5).replace(':', '.')} - ${currentMeeting.end_time.slice(0, 5).replace(':', '.')} WIB`
          : `${currentMeeting.start_time.slice(0, 5).replace(':', '.')} WIB – selesai`
      }\n` +
      `• Agenda: *${currentMeeting.title}*\n` +
      `• Tempat: ${currentMeeting.room}\n\n` +
      `Mohon kehadiran Bapak/Ibu tepat pada waktunya. Untuk konfirmasi kehadiran (RSVP), silakan cek tautan pribadi yang dikirimkan ke WhatsApp masing-masing.`
    );
  };

  const [groupCaption, setGroupCaption] = useState<string>(() => buildDefaultGroupCaption());

  useEffect(() => {
    setGroupCaption(buildDefaultGroupCaption());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    currentMeeting?.id,
    draft.letter_number,
    draft.recipient_mode,
    draft.collective_recipient_label,
    draft.attached_recipient_label,
    draft.time_display_mode,
    draft.sunday_label,
  ]);

  useEffect(() => {
    const groups = getWahaGroups(schoolProfile);
    setSavedGroups(groups);
    if (!targetGroup) {
      const def =
        groups.find((g) => g.is_default)?.group_id ||
        groups[0]?.group_id ||
        schoolProfile.waha_group_id ||
        '';
      if (def) setTargetGroup(def);
    }
  }, [schoolProfile, targetGroup]);

  useEffect(() => {
    const handleGroupsUpdate = (e: Event) => {
      const custom = e as CustomEvent<WahaGroup[]>;
      if (Array.isArray(custom.detail)) setSavedGroups(custom.detail);
      else setSavedGroups(getWahaGroups(schoolProfile));
    };
    window.addEventListener('smp_waha_groups_updated', handleGroupsUpdate);
    return () => window.removeEventListener('smp_waha_groups_updated', handleGroupsUpdate);
  }, [schoolProfile]);

  const showToast = (text: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToast({ text, type });
    setTimeout(() => setToast(null), 4500);
  };

  const isTargetAlreadySaved = savedGroups.some(
    (g) => g.group_id.trim() === targetGroup.trim()
  );

  const handleSaveNewGroupToDb = async () => {
    const cleanId = targetGroup.trim();
    if (!cleanId) return;
    setIsSavingGroup(true);
    const res = await addWahaGroup(
      newGroupName.trim() || cleanId,
      cleanId,
      savedGroups.length === 0
    );
    setSavedGroups(res.groups);
    setNewGroupName('');
    setShowSaveGroupForm(false);
    setIsSavingGroup(false);
    showToast(
      res.syncedToDb
        ? 'Grup WhatsApp berhasil disimpan ke database.'
        : 'Grup WhatsApp disimpan ke daftar lokal.'
    );
  };

  const handleSwitchRecipientMode = (mode: InvitationRecipientMode) => {
    setDraft((prev) => {
      const autoAttach =
        mode === 'attached'
          ? prev.attachment_text === '-----0-----' || !prev.attachment_text.trim()
            ? '1 (Satu) Lembar'
            : prev.attachment_text
          : prev.attachment_text === '1 (Satu) Lembar'
          ? '-----0-----'
          : prev.attachment_text;

      return {
        ...prev,
        recipient_mode: mode,
        attachment_text: autoAttach,
      };
    });
  };

  const handleSaveDraft = async (silent = false) => {
    if (!currentMeeting) return;
    setIsSavingDraft(true);
    setAutoSaveLabel('saving');
    try {
      const authoritativeNumber =
        currentMeeting.letter_number && currentMeeting.letter_number !== '-'
          ? currentMeeting.letter_number
          : draft.letter_number.trim() ||
            getDefaultLetterNumber(currentMeeting.letter_date || currentMeeting.meeting_date);
      const authoritativeDate = currentMeeting.letter_date?.trim() || draft.dispatch_date;

      const updatedDraft: InvitationLetterDraft = {
        ...draft,
        meeting_id: currentMeeting.id,
        letter_number: authoritativeNumber,
        dispatch_date: authoritativeDate,
      };
      await saveInvitationLetterDraft(updatedDraft);
      setDraft(updatedDraft);
      setAutoSaveLabel('saved');
      if (!silent) {
        showToast('Draf redaksi surat undangan berhasil disimpan.');
      }
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleSaveAsDefaultTemplate = async () => {
    setIsSavingTemplate(true);
    try {
      await saveDefaultInvitationLetterTemplate({
        subject_text: draft.subject_text,
        opening_greeting: draft.opening_greeting,
        opening_paragraph: draft.opening_paragraph,
        invitation_lead_paragraph: draft.invitation_lead_paragraph,
        time_display_mode: draft.time_display_mode,
        sunday_label: draft.sunday_label,
        closing_paragraph: draft.closing_paragraph,
        closing_greeting: draft.closing_greeting,
        default_footnote_note: draft.footnote_note,
      });
      showToast('Redaksi surat disimpan sebagai template standar untuk rapat berikutnya.');
    } finally {
      setIsSavingTemplate(false);
    }
  };

  const handleResetRedactionDefault = () => {
    if (!currentMeeting) return;
    const base = buildDefaultDraftForMeeting(
      currentMeeting,
      meetingTeachers,
      teachers,
      draft.dispatch_date
    );
    setDraft((prev) => ({
      ...prev,
      collective_recipient_label: inferCollectiveRecipientLabel(
        currentMeeting,
        meetingTeachers,
        teachers
      ),
      attached_recipient_label: 'Dewan Guru Terlampir',
      subject_text: DEFAULT_INVITATION_LETTER_TEMPLATE.subject_text,
      opening_greeting: DEFAULT_INVITATION_LETTER_TEMPLATE.opening_greeting,
      opening_paragraph: DEFAULT_INVITATION_LETTER_TEMPLATE.opening_paragraph,
      invitation_lead_paragraph: DEFAULT_INVITATION_LETTER_TEMPLATE.invitation_lead_paragraph,
      closing_paragraph: DEFAULT_INVITATION_LETTER_TEMPLATE.closing_paragraph,
      closing_greeting: DEFAULT_INVITATION_LETTER_TEMPLATE.closing_greeting,
      footnote_note: base.footnote_note,
    }));
    showToast('Redaksi dikembalikan ke teks bawaan.', 'info');
  };

  // Kirim link persetujuan QR Kepala Sekolah via WAHA (dengan fallback wa.me)
  const handleSendHeadmasterApprovalWa = async () => {
    if (!currentMeeting) return;
    setIsSendingHeadmasterWa(true);

    try {
      // Pastikan draft terbaru tersimpan sebelum Kepala Sekolah meninjau lewat link
      await handleSaveDraft(true);

      const headmasterPhone = schoolProfile.headmaster_phone || schoolProfile.phone || '';
      const headmasterName = schoolProfile.headmaster_name || 'Kepala Sekolah';
      const approvalUrl = buildRootPublicUrl(
        `sign=${currentMeeting.id}&role=headmaster&doc=invitation_letter`
      );

      if (isLetterSigned) {
        showToast('Surat undangan ini sudah disahkan oleh Kepala Sekolah. Membuka lembar status...', 'info');
        window.open(approvalUrl, '_blank');
        return;
      }

      const recipientLabel =
        draft.recipient_mode === 'attached'
          ? `${draft.attached_recipient_label} (${meetingTeachers.length} peserta)`
          : draft.collective_recipient_label;

      const msg =
        `*PERMOHONAN PERSETUJUAN & QR SURAT UNDANGAN RESMI*\n` +
        `Yth. Bapak/Ibu *${headmasterName}* (Kepala Sekolah)\n` +
        `${schoolProfile.school_name || 'SMP'}\n\n` +
        `Mohon persetujuan penerbitan QR Tanda Tangan Elektronik untuk Surat Undangan Dinas:\n` +
        `• Nomor Surat: ${draft.letter_number}\n` +
        `• Agenda: *${currentMeeting.title}*\n` +
        `• Tujuan: ${recipientLabel}\n` +
        `• Hari/Tanggal: ${formatIndonesianDay(currentMeeting.meeting_date, draft.sunday_label)}, ${formatIndonesianDateLong(currentMeeting.meeting_date)}\n` +
        `• Waktu & Tempat: ${currentMeeting.start_time.slice(0, 5)} WIB · ${currentMeeting.room}\n\n` +
        `Silakan klik tautan berikut untuk meninjau rincian surat dan mengaktifkan QR Verifikasi Kepala Sekolah:\n` +
        `👉 ${approvalUrl}\n\n` +
        `_Pesan otomatis melalui Sistem dePresent._`;

      if (headmasterPhone) {
        const res = await invokeWahaNotification({
          action: 'invitation_dispatch',
          recipient: headmasterPhone,
          message: msg,
          metadata: {
            meetingId: currentMeeting.id,
            role: 'headmaster',
            doc: 'invitation_letter',
          },
        });
        if (res.success) {
          showToast(
            `Tautan persetujuan surat undangan berhasil dikirim ke WhatsApp Kepala Sekolah (${headmasterPhone}).`
          );
          return;
        }
      }

      const cleanPhone = headmasterPhone.replace(/\D/g, '');
      const waUrl = cleanPhone
        ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`
        : `https://wa.me/?text=${encodeURIComponent(msg)}`;
      window.open(waUrl, '_blank');
      showToast('Membuka WhatsApp untuk mengirim tautan persetujuan Kepala Sekolah.', 'info');
    } finally {
      setIsSendingHeadmasterWa(false);
    }
  };

  // Unduh PDF A4 terkompresi (JPEG berkualitas tinggi ~350-750 KB, identik dengan kanvas A4)
  const handleDownloadPdf = async () => {
    if (!currentMeeting || !page1Ref.current) return;
    setIsExportingPdf(true);
    try {
      const page1Export = await captureElementAsJpeg(page1Ref.current, {
        pixelRatio: 1.75,
        quality: 0.9,
      });
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
        compress: true,
      });

      const pageWidthMm = 210;
      const p1HeightMm =
        page1Ref.current.scrollHeight && page1Ref.current.scrollWidth
          ? Math.min(297, (page1Ref.current.scrollHeight / page1Ref.current.scrollWidth) * pageWidthMm)
          : 297;
      pdf.addImage(page1Export.dataUrl, 'JPEG', 0, 0, pageWidthMm, p1HeightMm, undefined, 'FAST');

      if (draft.recipient_mode === 'attached' && page2Ref.current) {
        const page2Export = await captureElementAsJpeg(page2Ref.current, {
          pixelRatio: 1.75,
          quality: 0.9,
        });
        pdf.addPage('a4', 'portrait');
        const p2HeightMm =
          page2Ref.current.scrollHeight && page2Ref.current.scrollWidth
            ? Math.min(297, (page2Ref.current.scrollHeight / page2Ref.current.scrollWidth) * pageWidthMm)
            : 297;
        pdf.addImage(page2Export.dataUrl, 'JPEG', 0, 0, pageWidthMm, p2HeightMm, undefined, 'FAST');
      }

      const cleanTitle = currentMeeting.title.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
      pdf.save(`Surat_Undangan_${cleanTitle || 'Rapat'}_${currentMeeting.meeting_date}.pdf`);
      showToast('File PDF Surat Undangan berhasil diunduh.');
    } catch (err) {
      console.error('Failed to generate letter PDF:', err);
      showToast('Gagal menyusun PDF surat. Silakan coba lagi atau gunakan Cetak A4.', 'error');
    } finally {
      setIsExportingPdf(false);
    }
  };

  // Cetak A4 melalui dialog print browser
  const handlePrintLetter = () => {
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

  // Kirim gambar surat (Halaman 1, plus Halaman 2 bila Terlampir) langsung ke Grup WAHA tanpa unduh
  const handleSendLetterImageToGroup = async () => {
    if (!currentMeeting || !page1Ref.current) return;
    const target = targetGroup.trim();
    if (!target) {
      targetInputRef.current?.focus();
      showToast('Pilih atau isi Chat ID grup WhatsApp tujuan terlebih dahulu.', 'error');
      return;
    }

    setIsSendingGroupImage(true);
    setSendProgressText(
      draft.recipient_mode === 'attached' ? 'Menyiapkan Halaman 1/2...' : 'Menyiapkan gambar surat...'
    );

    try {
      const page1Png = await captureElementAsPng(page1Ref.current);
      setSendProgressText(
        draft.recipient_mode === 'attached' ? 'Mengirim Halaman 1/2 ke Grup...' : 'Mengirim ke Grup WAHA...'
      );

      const res1 = await invokeWahaNotification({
        action: 'invitation_dispatch',
        recipient: target,
        message: groupCaption.trim() || `Surat Undangan: ${currentMeeting.title}`,
        image: page1Png.dataUrl,
        filename: `surat-undangan-${currentMeeting.id.slice(0, 6)}-hal1.png`,
        metadata: {
          meetingId: currentMeeting.id,
          type: 'invitation_letter_image',
          page: 1,
        },
      });

      if (!res1.success) {
        showToast(`Gagal mengirim gambar surat ke WAHA: ${res1.message}`, 'error');
        return;
      }

      const responseType = (res1.responseData as { type?: string } | undefined)?.type;
      if (responseType === 'text') {
        showToast(
          'Pesan teks terkirim, namun gambar tidak terlampir karena Edge Function belum mendukung base64. Perbarui skrip di Pengaturan WAHA.',
          'error'
        );
        return;
      }

      if (draft.recipient_mode === 'attached' && page2Ref.current) {
        await new Promise((r) => setTimeout(r, 600));
        setSendProgressText('Mengirim Lampiran (Halaman 2/2)...');
        const page2Png = await captureElementAsPng(page2Ref.current);

        const res2 = await invokeWahaNotification({
          action: 'invitation_dispatch',
          recipient: target,
          message: `📎 *Lampiran Daftar Peserta Undangan*\nNomor Surat: \`${draft.letter_number}\`\nAgenda: *${currentMeeting.title}* (${meetingTeachers.length} peserta)`,
          image: page2Png.dataUrl,
          filename: `surat-undangan-${currentMeeting.id.slice(0, 6)}-lampiran.png`,
          metadata: {
            meetingId: currentMeeting.id,
            type: 'invitation_letter_attachment',
            page: 2,
          },
        });

        if (!res2.success) {
          showToast(
            `Halaman utama surat terkirim, tetapi lampiran halaman 2 gagal dikirim: ${res2.message}`,
            'error'
          );
          return;
        }
        showToast(
          `Surat undangan beserta lampiran daftar guru (2 gambar) berhasil dikirim ke grup ${target}!`
        );
      } else {
        showToast(`Gambar Surat Undangan Resmi berhasil dikirim ke grup ${target}!`);
      }
    } catch (err) {
      console.error('Error sending letter image to group:', err);
      showToast('Terjadi kesalahan saat merender atau mengirim gambar surat ke WAHA.', 'error');
    } finally {
      setIsSendingGroupImage(false);
      setSendProgressText(null);
    }
  };

  if (!currentMeeting) {
    return (
      <div className="bg-white dark:bg-[#072b2f] border border-slate-200 dark:border-[#0f4950] rounded-2xl p-8 text-center space-y-2">
        <Mail className="w-8 h-8 text-teal-600 dark:text-teal-400 mx-auto" />
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Belum Ada Agenda Rapat
        </h3>
        <p className="text-xs text-slate-500 dark:text-teal-200/75">
          Buat agenda rapat terlebih dahulu di menu Agenda Rapat untuk menerbitkan surat undangan resmi.
        </p>
      </div>
    );
  }

  const timeDisplayText =
    draft.time_display_mode === 'range'
      ? `${currentMeeting.start_time.slice(0, 5).replace(':', '.')} - ${currentMeeting.end_time
          .slice(0, 5)
          .replace(':', '.')} WIB`
      : `${currentMeeting.start_time.slice(0, 5).replace(':', '.')} WIB – selesai`;

  const dayDisplayText = formatIndonesianDay(currentMeeting.meeting_date, draft.sunday_label);
  const meetingDateLong = formatIndonesianDateLong(currentMeeting.meeting_date);
  const dispatchDateLong = formatIndonesianDateLong(draft.dispatch_date);
  const recipientDisplayLabel =
    draft.recipient_mode === 'attached'
      ? draft.attached_recipient_label.trim() || 'Dewan Guru Terlampir'
      : draft.collective_recipient_label.trim() || 'Seluruh Dewan Guru';

  const approvalUrlPreview =
    typeof window !== 'undefined'
      ? buildRootPublicUrl(`sign=${currentMeeting.id}&role=headmaster&doc=invitation_letter`)
      : '';

  return (
    <div className="space-y-4">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`no-print fixed bottom-4 right-4 left-4 sm:left-auto z-50 px-3.5 py-2.5 rounded-xl shadow-xl flex items-center gap-2.5 border text-xs sm:text-sm font-medium ${
            toast.type === 'error'
              ? 'bg-rose-950 text-rose-200 border-rose-800'
              : toast.type === 'info'
              ? 'bg-sky-950 text-sky-200 border-sky-800'
              : 'bg-emerald-950 text-emerald-200 border-emerald-800'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SCREEN TOOLBAR & WORKSPACE CONTROLS                                       */}
      {/* ========================================================================= */}
      <div className="no-print space-y-4">
        {/* Top Action Header (Lega: Agenda Rapat + Read-Only Nomor/Tanggal + 1 Tombol Pengesahan Kepsek) */}
        <div className="bg-white dark:bg-[#072b2f] border border-slate-200 dark:border-[#0f4950] rounded-xl p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 flex-1">
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-teal-200 mb-1">
                Agenda Rapat
              </label>
              <select
                value={currentMeeting?.id || selectedMeetingId}
                onChange={(e) => handleChangeMeeting(e.target.value)}
                className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-teal-100 focus:outline-hidden focus:border-teal-500"
              >
                {sortedMeetingsList.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.status === 'active' ? '[Aktif] ' : ''}
                    {m.meeting_date} · {m.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-4">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-teal-200 mb-1">
                Nomor Surat <span className="font-normal text-slate-400 dark:text-teal-300/60">(dari Agenda Rapat)</span>
              </label>
              <input
                type="text"
                value={draft.letter_number}
                readOnly
                tabIndex={-1}
                title="Diubah melalui menu Agenda Rapat"
                className="w-full bg-slate-100 dark:bg-[#031e21]/70 border border-slate-200 dark:border-[#0f4950] rounded-lg px-2.5 py-1.5 text-xs font-mono font-semibold text-slate-700 dark:text-teal-200 cursor-default select-all focus:outline-hidden"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-teal-200 mb-1">
                Tanggal Surat <span className="font-normal text-slate-400 dark:text-teal-300/60">(Read-only)</span>
              </label>
              <input
                type="text"
                value={dispatchDateLong}
                readOnly
                tabIndex={-1}
                title="Diubah melalui menu Agenda Rapat"
                className="w-full bg-slate-100 dark:bg-[#031e21]/70 border border-slate-200 dark:border-[#0f4950] rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-teal-200 cursor-default focus:outline-hidden"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSendHeadmasterApprovalWa}
              disabled={isSendingHeadmasterWa}
              className={`w-full lg:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isLetterSigned
                  ? 'bg-emerald-700 hover:bg-emerald-600 text-white'
                  : 'bg-indigo-700 hover:bg-indigo-600 text-white'
              }`}
              title="Kirim tautan persetujuan QR Surat ke WhatsApp Kepala Sekolah"
            >
              {isSendingHeadmasterWa ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5" />
              )}
              <span>{isLetterSigned ? 'QR Kepsek Sah' : 'TTD Kepsek (WA)'}</span>
            </button>
          </div>
        </div>

        {/* Status Bar: QR Verification Status & Target Summary (Zero-pill clean text) */}
        <div className="bg-white dark:bg-[#072b2f] border border-slate-200 dark:border-[#0f4950] rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-slate-700 dark:text-teal-100">
            <span className="font-semibold">
              Status QR Surat:{' '}
              <span className={isLetterSigned ? 'text-emerald-700 dark:text-emerald-300 font-bold' : 'text-amber-700 dark:text-amber-300 font-bold'}>
                {isLetterSigned
                  ? `Disetujui Kepala Sekolah (${letterHeadSig?.verification_code})`
                  : 'Menunggu Persetujuan Kepala Sekolah via Link WA'}
              </span>
            </span>
            <span aria-hidden="true" className="text-slate-400">·</span>
            <span className="text-slate-500 dark:text-teal-300/80 font-mono tabular-nums">
              {meetingTeachers.length} peserta terundang
            </span>
            <span aria-hidden="true" className="text-slate-400">·</span>
            <span className="text-slate-500 dark:text-teal-300/80">
              {draft.recipient_mode === 'attached' ? '2 Halaman (Surat + Lampiran)' : '1 Halaman (Kolektif)'}
            </span>
          </div>

          <div className="flex items-center gap-3">
            {isLetterSigned && verificationUrl ? (
              <a
                href={verificationUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:underline"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Halaman Verifikasi QR</span>
              </a>
            ) : (
              approvalUrlPreview && (
                <a
                  href={approvalUrlPreview}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Buka Tautan TTD Kepsek</span>
                </a>
              )
            )}
          </div>
        </div>

        {/* 2-Column Workspace: Left Controls/Editor & Right Live A4 Preview */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* LEFT PANEL: Editor Tujuan, Redaksi & Kirim Gambar WAHA */}
          <div className="xl:col-span-4 space-y-4">
            {/* Card 1: Tujuan & Format Meta Surat */}
            <section className="bg-white dark:bg-[#072b2f] border border-slate-200 dark:border-[#0f4950] rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#0f4950] pb-2 gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-white flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                  <span>Tujuan Penerima Surat</span>
                </h3>
                <button
                  type="button"
                  onClick={() => handleSaveDraft(false)}
                  disabled={isSavingDraft}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                >
                  <Save className="w-3 h-3" />
                  <span>{isSavingDraft ? 'Menyimpan...' : 'Simpan Draf'}</span>
                </button>
              </div>

              {/* Segmented Toggle: Kolektif vs Per Guru Terlampir */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-[#031e21] rounded-lg">
                <button
                  type="button"
                  onClick={() => handleSwitchRecipientMode('collective')}
                  className={`py-1.5 px-2.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    draft.recipient_mode === 'collective'
                      ? 'bg-white dark:bg-[#072b2f] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-teal-300/80 hover:text-slate-900'
                  }`}
                >
                  Kolektif
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchRecipientMode('attached')}
                  className={`py-1.5 px-2.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    draft.recipient_mode === 'attached'
                      ? 'bg-white dark:bg-[#072b2f] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-teal-300/80 hover:text-slate-900'
                  }`}
                >
                  Per Guru Terlampir
                </button>
              </div>

              {draft.recipient_mode === 'collective' ? (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-teal-200 mb-1">
                    Tujuan (Kepada Yth.)
                  </label>
                  <input
                    type="text"
                    value={draft.collective_recipient_label}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, collective_recipient_label: e.target.value }))
                    }
                    placeholder="Seluruh Dewan Guru"
                    className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-teal-100 focus:outline-hidden focus:border-teal-500"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-teal-300/70 mt-1">
                    Contoh: Seluruh Dewan Guru, Seluruh Staf Struktural, atau Seluruh Wali Kelas.
                  </p>
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-teal-200 mb-1">
                    Label Halaman Utama (Kepada Yth.)
                  </label>
                  <input
                    type="text"
                    value={draft.attached_recipient_label}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, attached_recipient_label: e.target.value }))
                    }
                    placeholder="Dewan Guru Terlampir"
                    className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-teal-100 focus:outline-hidden focus:border-teal-500"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-teal-300/70 mt-1">
                    Daftar {meetingTeachers.length} guru terundang otomatis dicetak pada Halaman 2 (Lampiran).
                  </p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-teal-200 mb-1">
                    Lampiran
                  </label>
                  <input
                    type="text"
                    value={draft.attachment_text}
                    onChange={(e) => setDraft((prev) => ({ ...prev, attachment_text: e.target.value }))}
                    className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-teal-100 focus:outline-hidden focus:border-teal-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-teal-200 mb-1">
                    Perihal
                  </label>
                  <input
                    type="text"
                    value={draft.subject_text}
                    onChange={(e) => setDraft((prev) => ({ ...prev, subject_text: e.target.value }))}
                    className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-teal-100 focus:outline-hidden focus:border-teal-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-teal-200 mb-1">
                    Format Waktu
                  </label>
                  <select
                    value={draft.time_display_mode}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        time_display_mode: e.target.value as 'until_finish' | 'range',
                      }))
                    }
                    className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-2 py-1.5 text-xs text-slate-900 dark:text-teal-100 focus:outline-hidden"
                  >
                    <option value="until_finish">WIB – selesai</option>
                    <option value="range">Jam Mulai - Selesai</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-teal-200 mb-1">
                    Penulisan Hari Ahad
                  </label>
                  <select
                    value={draft.sunday_label}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        sunday_label: e.target.value as 'AHAD' | 'MINGGU',
                      }))
                    }
                    className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-2 py-1.5 text-xs text-slate-900 dark:text-teal-100 focus:outline-hidden"
                  >
                    <option value="AHAD">AHAD</option>
                    <option value="MINGGU">MINGGU</option>
                  </select>
                </div>
              </div>
            </section>

            {/* Card 2: Redaksi & Keterangan Kaki Surat */}
            <section className="bg-white dark:bg-[#072b2f] border border-slate-200 dark:border-[#0f4950] rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#0f4950] pb-2 gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-white flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                  <span>Redaksi &amp; Keterangan</span>
                </h3>
                <button
                  type="button"
                  onClick={handleResetRedactionDefault}
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:text-teal-300 inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-teal-200 mb-1">
                  Paragraf Pembuka &amp; Silaturrahmi
                </label>
                <textarea
                  rows={3}
                  value={draft.opening_paragraph}
                  onChange={(e) => setDraft((prev) => ({ ...prev, opening_paragraph: e.target.value }))}
                  className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-teal-100 focus:outline-hidden focus:border-teal-500 leading-relaxed"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-teal-200 mb-1">
                  Kalimat Ajakan Undangan
                </label>
                <textarea
                  rows={3}
                  value={draft.invitation_lead_paragraph}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, invitation_lead_paragraph: e.target.value }))
                  }
                  className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-teal-100 focus:outline-hidden focus:border-teal-500 leading-relaxed"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-teal-200 mb-1">
                  Paragraf Penutup
                </label>
                <textarea
                  rows={2}
                  value={draft.closing_paragraph}
                  onChange={(e) => setDraft((prev) => ({ ...prev, closing_paragraph: e.target.value }))}
                  className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-teal-100 focus:outline-hidden focus:border-teal-500 leading-relaxed"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-teal-200 mb-1">
                  Keterangan Kaki (Sudut Kiri Bawah)
                </label>
                <textarea
                  rows={2}
                  value={draft.footnote_note}
                  onChange={(e) => setDraft((prev) => ({ ...prev, footnote_note: e.target.value }))}
                  placeholder="Contoh: Dewan Guru wajib membawa Jurnal Mengajar masing-masing."
                  className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-teal-100 focus:outline-hidden focus:border-teal-500 leading-relaxed"
                />
              </div>

              <button
                type="button"
                onClick={handleSaveAsDefaultTemplate}
                disabled={isSavingTemplate}
                className="w-full py-2 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#031e21] dark:hover:bg-[#0b383d] border border-slate-300 dark:border-[#0f4950] text-xs font-semibold text-slate-800 dark:text-teal-100 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Check className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                <span>{isSavingTemplate ? 'Menyimpan...' : 'Simpan Jadi Template Default'}</span>
              </button>
            </section>

            {/* Card 3: Kirim Lampiran Gambar Surat ke Grup WhatsApp (WAHA) */}
            <section className="bg-white dark:bg-[#072b2f] border border-slate-200 dark:border-[#0f4950] rounded-xl p-4 space-y-3">
              <div className="border-b border-slate-200 dark:border-[#0f4950] pb-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-white flex items-center gap-1.5">
                  <Send className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Kirim Gambar Surat ke Grup WAHA</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-teal-300/75 mt-0.5">
                  Broadcast personal ke guru tetap via RSVP teks di menu Buku Ekspedisi.
                </p>
              </div>

              <div className="space-y-2">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-teal-200">
                  Grup WhatsApp Tujuan
                </label>

                {savedGroups.length > 0 && (
                  <select
                    value={isTargetAlreadySaved ? targetGroup.trim() : '__custom__'}
                    onChange={(e) => {
                      if (e.target.value !== '__custom__') {
                        setTargetGroup(e.target.value);
                        setShowSaveGroupForm(false);
                      } else {
                        targetInputRef.current?.focus();
                      }
                    }}
                    className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-teal-100 focus:outline-hidden"
                  >
                    {savedGroups.map((g) => (
                      <option key={g.id} value={g.group_id}>
                        {g.name} ({g.group_id}){g.is_default ? ' • Utama' : ''}
                      </option>
                    ))}
                    <option value="__custom__">+ Input Chat ID Grup Lain...</option>
                  </select>
                )}

                <div className="flex items-center gap-1.5">
                  <input
                    ref={targetInputRef}
                    type="text"
                    value={targetGroup}
                    onChange={(e) => setTargetGroup(e.target.value)}
                    placeholder="120363xxxx@g.us"
                    className="flex-1 bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-teal-100 focus:outline-hidden focus:border-teal-500"
                  />
                  {targetGroup.trim() && !isTargetAlreadySaved && !showSaveGroupForm && (
                    <button
                      type="button"
                      onClick={() => setShowSaveGroupForm(true)}
                      className="px-2.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-600 text-white text-[11px] font-semibold whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Simpan DB</span>
                    </button>
                  )}
                </div>

                {showSaveGroupForm && !isTargetAlreadySaved && (
                  <div className="flex items-center gap-1.5 p-2 rounded-lg bg-slate-50 dark:bg-[#031e21] border border-slate-200 dark:border-[#0f4950]">
                    <input
                      type="text"
                      value={newGroupName}
                      onChange={(e) => setNewGroupName(e.target.value)}
                      placeholder="Nama grup (mis. Dewan Guru)"
                      className="flex-1 bg-white dark:bg-[#072b2f] border border-slate-300 dark:border-[#0f4950] rounded px-2 py-1 text-xs text-slate-900 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={handleSaveNewGroupToDb}
                      disabled={isSavingGroup}
                      className="px-2 py-1 rounded bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      {isSavingGroup ? '...' : 'Simpan'}
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-teal-200 mb-1">
                  Teks Pengantar (Caption Gambar Grup)
                </label>
                <textarea
                  rows={5}
                  value={groupCaption}
                  onChange={(e) => setGroupCaption(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-2.5 py-1.5 text-[11.5px] font-mono text-slate-900 dark:text-teal-100 focus:outline-hidden focus:border-teal-500 leading-relaxed"
                />
              </div>

              <button
                type="button"
                onClick={handleSendLetterImageToGroup}
                disabled={isSendingGroupImage || !targetGroup.trim()}
                className="w-full py-2.5 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {isSendingGroupImage ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>{sendProgressText || 'Mengirim Gambar...'}</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {draft.recipient_mode === 'attached'
                        ? 'Kirim Gambar Surat + Lampiran ke Grup'
                        : 'Kirim Gambar Surat ke Grup WAHA'}
                    </span>
                  </>
                )}
              </button>
            </section>
          </div>

          {/* RIGHT PANEL: TOOLBAR DOKUMEN + PRATINJAU KERTAS A4 */}
          <div className="xl:col-span-8 space-y-3">
            {/* Toolbar Output Dokumen di atas pratinjau A4 agar header utama tidak sesak */}
            <div className="bg-white dark:bg-[#072b2f] border border-slate-200 dark:border-[#0f4950] rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-teal-100">
                <span className="font-semibold">Pratinjau Dokumen A4</span>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span className="text-[11px] text-slate-500 dark:text-teal-300/75">
                  {autoSaveLabel === 'saving' ? 'Menyimpan draf...' : 'Draf tersimpan otomatis'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={isExportingPdf}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-600 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {isExportingPdf ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>{isExportingPdf ? 'Membuat PDF...' : 'Unduh PDF'}</span>
                </button>

                <button
                  type="button"
                  onClick={handlePrintLetter}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 dark:bg-[#031e21] dark:hover:bg-[#0b383d] text-slate-800 dark:text-teal-100 border border-slate-300 dark:border-[#0f4950] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                  <span>Cetak A4</span>
                </button>
              </div>
            </div>

            <div className="bg-slate-200/70 dark:bg-[#041d20] border border-slate-300 dark:border-[#0f4950] rounded-xl p-3 sm:p-5 overflow-x-auto">
              <div className="flex flex-col items-center gap-6 min-w-[794px]">
                {/* ================================================================= */}
                {/* HALAMAN 1: SURAT UNDANGAN KEDINASAN RESMI                         */}
                {/* ================================================================= */}
                <div
                  ref={page1Ref}
                  className="infographic-light-card w-[794px] min-h-[1123px] bg-white text-black px-[54px] pt-[34px] pb-[42px] border border-slate-300 shadow-lg flex flex-col"
                >
                  {/* KOP SURAT SESUAI TEMPLATE PROFIL SEKOLAH */}
                  <div className="border-b-4 border-double border-slate-900 pb-3 mb-5 text-center relative font-serif">
                    <div className="w-[74px] h-[74px] absolute left-1 top-0.5 flex items-center justify-center font-bold text-xs text-blue-950 font-sans">
                      {schoolProfile.logo_url ? (
                        <img
                          src={schoolProfile.logo_url}
                          alt="Logo Sekolah"
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <div className="w-full h-full border border-slate-300 flex items-center justify-center text-slate-400">
                          LOGO
                        </div>
                      )}
                    </div>
                    <div className="px-20">
                      {schoolProfile.foundation_name && (
                        <h2 className="text-[14px] font-black uppercase tracking-wider text-blue-950 leading-tight">
                          {schoolProfile.foundation_name}
                        </h2>
                      )}
                      <h1 className="text-[19px] font-black uppercase tracking-tight text-slate-900 leading-tight mt-0.5">
                        {schoolProfile.school_name || 'SMP MUHAMMADIYAH 1 GOMBONG'}
                      </h1>
                      <p className="text-[11px] text-slate-700 font-sans mt-1">
                        {schoolProfile.address || ''}
                        {schoolProfile.city ? `, ${schoolProfile.city}` : ''}
                        {schoolProfile.province ? ` - ${schoolProfile.province}` : ''}
                        {schoolProfile.postal_code ? ` Kode Pos ${schoolProfile.postal_code}` : ''}
                        {' '}· NPSN: {schoolProfile.npsn || '-'}
                      </p>
                      <p className="text-[10.5px] text-slate-600 font-sans">
                        Telepon: {schoolProfile.phone || '-'}
                        {schoolProfile.email ? ` · Email: ${schoolProfile.email}` : ''}
                        {schoolProfile.website ? ` · Website: ${schoolProfile.website}` : ''}
                      </p>
                    </div>
                  </div>

                  {/* ISI SURAT (BOOK ANTIQUA: NOMOR SURAT - TTD & FOOTER) */}
                  <div className="flex-1 flex flex-col" style={{ fontFamily: LETTER_BODY_FONT }}>
                  {/* HEADER META 2 KOLOM: NOMOR/LAMPIRAN/PERIHAL & TANGGAL/KEPADA YTH */}
                  <div className="grid grid-cols-[minmax(0,1fr)_240px] gap-4 text-[13.5px] leading-[1.45] mb-5">
                  {/* Left Metadata Table */}
                  <div className="self-start min-w-0">
                    <table className="w-full border-collapse text-[13.5px]">
                      <tbody>
                        <tr>
                          <td className="w-[82px] align-top py-0.5 whitespace-nowrap">Nomor</td>
                          <td className="w-[14px] align-top py-0.5">:</td>
                          <td className="align-top py-0.5 font-normal whitespace-nowrap">{draft.letter_number}</td>
                        </tr>
                        <tr>
                          <td className="align-top py-0.5 whitespace-nowrap">Lampiran</td>
                          <td className="align-top py-0.5">:</td>
                          <td className="align-top py-0.5 whitespace-nowrap">{draft.attachment_text || '-----0-----'}</td>
                        </tr>
                        <tr>
                          <td className="align-top py-0.5 whitespace-nowrap">Perihal</td>
                          <td className="align-top py-0.5">:</td>
                          <td className="align-top py-0.5 font-bold underline tracking-wide">
                            {draft.subject_text || 'UNDANGAN'}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {/* Right Date & Recipient Block */}
                  <div className="text-[13.5px] leading-[1.45]">
                    <div>
                      {schoolProfile.city || 'Kraksaan'}, {dispatchDateLong}
                    </div>
                    <div className="mt-5">Kepada Yth:</div>
                    <div className="font-bold">{recipientDisplayLabel}</div>
                    <div>{schoolProfile.school_name || 'SMP Muhammadiyah 1 Gombong'}</div>
                    <div>Di</div>
                    <div className="pl-10">Tempat</div>
                  </div>
                </div>

                {/* ISI SURAT (SEJAJAR KOLOM NILAI META) */}
                <div className="pl-[96px] pr-2 text-[13.5px] leading-[1.6] text-justify space-y-3">
                  <p className="font-bold italic text-left">{draft.opening_greeting}</p>

                  <p style={{ textIndent: '38px' }}>{draft.opening_paragraph}</p>

                  <p style={{ textIndent: '38px' }}>{draft.invitation_lead_paragraph}</p>

                  {/* Blok Jadwal Terstruktur */}
                  <div className="pl-[38px] py-1 text-left">
                    <table className="border-collapse text-[13.5px] leading-[1.55]">
                      <tbody>
                        <tr>
                          <td className="w-[88px] align-top py-0.5">Hari</td>
                          <td className="w-[14px] align-top py-0.5">:</td>
                          <td className="align-top py-0.5 font-bold">{dayDisplayText}</td>
                        </tr>
                        <tr>
                          <td className="align-top py-0.5">Tanggal</td>
                          <td className="align-top py-0.5">:</td>
                          <td className="align-top py-0.5">{meetingDateLong}</td>
                        </tr>
                        <tr>
                          <td className="align-top py-0.5">Waktu</td>
                          <td className="align-top py-0.5">:</td>
                          <td className="align-top py-0.5">{timeDisplayText}</td>
                        </tr>
                        <tr>
                          <td className="align-top py-0.5">Agenda</td>
                          <td className="align-top py-0.5">:</td>
                          <td className="align-top py-0.5 font-bold">{currentMeeting.title}</td>
                        </tr>
                        <tr>
                          <td className="align-top py-0.5">Tempat</td>
                          <td className="align-top py-0.5">:</td>
                          <td className="align-top py-0.5">{currentMeeting.room}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  <p style={{ textIndent: '38px' }}>{draft.closing_paragraph}</p>

                  <p className="font-bold italic text-left">{draft.closing_greeting}</p>
                </div>

                {/* BLOK PENGESAHAN KANAN BAWAH (PENGGANTI TTD & STEMPEL BASAH -> QR APLIKASI) */}
                <div className="flex justify-end mt-6 pr-6 text-[13.5px] leading-[1.4]">
                  <div className="w-[265px] text-left">
                    <div>Kepala Sekolah,</div>

                    <div className="my-2.5 min-h-[88px] flex flex-col justify-center">
                      {isLetterSigned && qrDataUrl ? (
                        <div className="flex items-center gap-2.5">
                          <a
                            href={verificationUrl || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-block shrink-0"
                            title="Klik untuk membuka portal verifikasi keaslian surat"
                          >
                            <img
                              src={qrDataUrl}
                              alt="QR Verifikasi Kepala Sekolah"
                              className="w-[76px] h-[76px] object-contain border border-slate-400 p-0.5 bg-white"
                            />
                          </a>
                          <div className="text-[9.5px] leading-tight text-slate-700 font-sans">
                            <div className="font-bold text-black uppercase tracking-tight">
                              Ditandatangani Elektronik
                            </div>
                            <div className="font-mono font-bold text-slate-900 mt-0.5">
                              {letterHeadSig?.verification_code}
                            </div>
                            {letterHeadSig?.signed_at && (
                              <div className="text-slate-600 mt-0.5">
                                {new Date(letterHeadSig.signed_at).toLocaleDateString('id-ID', {
                                  day: '2-digit',
                                  month: 'short',
                                  year: 'numeric',
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="h-[76px] border border-dashed border-slate-400 px-3 flex items-center text-[10.5px] text-slate-500 italic font-sans">
                          Menunggu persetujuan &amp; QR Verifikasi Kepala Sekolah
                        </div>
                      )}
                    </div>

                    <div className="font-bold underline">
                      {schoolProfile.headmaster_name || 'Kepala Sekolah'}
                    </div>
                    <div>NIY. {schoolProfile.headmaster_niy || '-'}</div>
                  </div>
                </div>

                {/* CATATAN KAKI KIRI BAWAH (KETERANGAN) */}
                {draft.footnote_note.trim() && (
                  <div className="mt-auto pt-8 text-[12px] leading-snug italic text-black">
                    <div>Keterangan:</div>
                    <div className="whitespace-pre-line">{draft.footnote_note}</div>
                  </div>
                )}
                  </div>
                </div>

              {/* ================================================================= */}
              {/* HALAMAN 2: LAMPIRAN DAFTAR GURU TERUNDANG (MODE TERLAMPIR)        */}
              {/* ================================================================= */}
              {draft.recipient_mode === 'attached' && (
                <div
                  ref={page2Ref}
                  className="infographic-light-card w-[794px] min-h-[1123px] bg-white text-black px-[54px] pt-[34px] pb-[42px] border border-slate-300 shadow-lg flex flex-col"
                  style={{ fontFamily: LETTER_BODY_FONT }}
                >
                  {/* Header Lampiran */}
                  <div className="border-b-2 border-black pb-2 mb-4 flex items-start justify-between gap-4 text-[12px]">
                    <div className="min-w-0">
                      <div className="font-bold uppercase tracking-wide text-[13px]">
                        Lampiran Surat Undangan
                      </div>
                      <div className="text-[11.5px] mt-0.5">
                        {schoolProfile.school_name || 'SMP Muhammadiyah 1 Gombong'}
                      </div>
                    </div>
                    <table className="text-[11.5px] border-collapse shrink-0 max-w-[60%]">
                      <tbody>
                        <tr>
                          <td className="pr-2 whitespace-nowrap align-top">Nomor</td>
                          <td className="pr-1 align-top">:</td>
                          <td className="font-bold whitespace-nowrap align-top">{draft.letter_number}</td>
                        </tr>
                        <tr>
                          <td className="pr-2 whitespace-nowrap align-top">Tanggal</td>
                          <td className="pr-1 align-top">:</td>
                          <td className="whitespace-nowrap align-top">{dispatchDateLong}</td>
                        </tr>
                        <tr>
                          <td className="pr-2 whitespace-nowrap align-top">Agenda</td>
                          <td className="pr-1 align-top">:</td>
                          <td className="font-bold align-top">{currentMeeting.title}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  <div className="text-[13px] font-bold uppercase text-center mb-3 tracking-wide">
                    DAFTAR DEWAN GURU &amp; PEGAWAI YANG DIUNDANG
                  </div>

                  <div className="text-[12px] mb-3">
                    Hari/Tanggal: <strong>{dayDisplayText}, {meetingDateLong}</strong> · Waktu: {timeDisplayText} · Tempat: {currentMeeting.room}
                  </div>

                  {/* Tabel Daftar Penerima Undangan (4 Kolom, tanpa Kelompok) */}
                  <table className="w-full border-collapse border border-black text-[12px]">
                    <thead>
                      <tr className="bg-slate-100 text-center font-bold">
                        <th className="border border-black py-1.5 px-2 w-10">No</th>
                        <th className="border border-black py-1.5 px-2.5 text-left">Nama Lengkap</th>
                        <th className="border border-black py-1.5 px-2.5 w-36 text-left">NIY</th>
                        <th className="border border-black py-1.5 px-2.5 text-left">Jabatan / Mapel</th>
                      </tr>
                    </thead>
                    <tbody>
                      {meetingTeachers.map((teacher, idx) => (
                        <tr key={teacher.id}>
                          <td className="border border-black py-1 px-2 text-center">{idx + 1}</td>
                          <td className="border border-black py-1 px-2.5 font-bold">{teacher.name}</td>
                          <td className="border border-black py-1 px-2.5">{teacher.niy || '-'}</td>
                          <td className="border border-black py-1 px-2.5">{teacher.role_title}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  {/* Pengesahan Kepala Sekolah di Lampiran */}
                  <div className="flex justify-end mt-8 pr-6 text-[13px] leading-[1.4]">
                    <div className="w-[250px] text-left">
                      <div>
                        {schoolProfile.city || 'Kraksaan'}, {dispatchDateLong}
                      </div>
                      <div>Kepala Sekolah,</div>
                      <div className="my-2 min-h-[76px] flex items-center">
                        {isLetterSigned && qrDataUrl ? (
                          <div className="flex items-center gap-2.5">
                            <img
                              src={qrDataUrl}
                              alt="QR Verifikasi Kepala Sekolah"
                              className="w-[68px] h-[68px] object-contain border border-slate-400 p-0.5 bg-white shrink-0"
                            />
                            <div className="text-[9.5px] leading-tight font-sans text-slate-700">
                              <div className="font-bold text-black uppercase">Sah Elektronik</div>
                              <div className="font-mono font-bold text-slate-900">
                                {letterHeadSig?.verification_code}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="h-[68px] border border-dashed border-slate-400 px-3 flex items-center text-[10px] text-slate-500 italic font-sans">
                            Menunggu QR Kepala Sekolah
                          </div>
                        )}
                      </div>
                      <div className="font-bold underline">
                        {schoolProfile.headmaster_name || 'Kepala Sekolah'}
                      </div>
                      <div>NIY. {schoolProfile.headmaster_niy || '-'}</div>
                    </div>
                  </div>
                </div>
              )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* PRINT-ONLY CONTAINER (KHUSUS SURAT UNDANGAN A4 BERSIH)                    */}
      {/* ========================================================================= */}
      <div className="hidden print:block print-container bg-white text-black">
        <div
          className={`w-full bg-white text-black px-8 py-4 flex flex-col ${
            draft.recipient_mode === 'attached' ? 'page-break-after' : ''
          }`}
          style={{
            minHeight: '268mm',
          }}
        >
          {/* KOP SURAT CETAK SESUAI TEMPLATE PROFIL SEKOLAH */}
          <div className="border-b-4 border-double border-slate-900 pb-2.5 mb-5 text-center relative font-serif">
            <div className="w-[68px] h-[68px] absolute left-1 top-0.5 flex items-center justify-center font-bold text-xs text-blue-950 font-sans">
              {schoolProfile.logo_url ? (
                <img
                  src={schoolProfile.logo_url}
                  alt="Logo Sekolah"
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="w-full h-full border border-slate-300 flex items-center justify-center text-[10px]">
                  LOGO
                </div>
              )}
            </div>
            <div className="px-16">
              {schoolProfile.foundation_name && (
                <h2 className="text-[13px] font-black uppercase tracking-wider text-blue-950 leading-tight">
                  {schoolProfile.foundation_name}
                </h2>
              )}
              <h1 className="text-[18px] font-black uppercase tracking-tight text-slate-900 leading-tight mt-0.5">
                {schoolProfile.school_name || 'SMP MUHAMMADIYAH 1 GOMBONG'}
              </h1>
              <p className="text-[10.5px] text-slate-700 font-sans mt-1">
                {schoolProfile.address || ''}
                {schoolProfile.city ? `, ${schoolProfile.city}` : ''}
                {schoolProfile.province ? ` - ${schoolProfile.province}` : ''}
                {schoolProfile.postal_code ? ` Kode Pos ${schoolProfile.postal_code}` : ''}
                {' '}· NPSN: {schoolProfile.npsn || '-'}
              </p>
              <p className="text-[10px] text-slate-600 font-sans">
                Telepon: {schoolProfile.phone || '-'}
                {schoolProfile.email ? ` · Email: ${schoolProfile.email}` : ''}
                {schoolProfile.website ? ` · Website: ${schoolProfile.website}` : ''}
              </p>
            </div>
          </div>

          {/* ISI SURAT CETAK (BOOK ANTIQUA: NOMOR SURAT - TTD & FOOTER) */}
          <div className="flex-1 flex flex-col" style={{ fontFamily: LETTER_BODY_FONT }}>
          {/* META 2 KOLOM CETAK */}
          <div className="grid grid-cols-[minmax(0,1fr)_235px] gap-4 text-[13px] leading-[1.45] mb-5">
            <div className="min-w-0">
              <table className="w-full border-collapse text-[13px]">
                <tbody>
                  <tr>
                    <td className="w-[80px] align-top py-0.5 whitespace-nowrap">Nomor</td>
                    <td className="w-[14px] align-top py-0.5">:</td>
                    <td className="align-top py-0.5 whitespace-nowrap">{draft.letter_number}</td>
                  </tr>
                  <tr>
                    <td className="align-top py-0.5 whitespace-nowrap">Lampiran</td>
                    <td className="align-top py-0.5">:</td>
                    <td className="align-top py-0.5 whitespace-nowrap">{draft.attachment_text || '-----0-----'}</td>
                  </tr>
                  <tr>
                    <td className="align-top py-0.5 whitespace-nowrap">Perihal</td>
                    <td className="align-top py-0.5">:</td>
                    <td className="align-top py-0.5 font-bold underline tracking-wide">
                      {draft.subject_text || 'UNDANGAN'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="text-[13px] leading-[1.45]">
              <div>
                {schoolProfile.city || 'Kraksaan'}, {dispatchDateLong}
              </div>
              <div className="mt-5">Kepada Yth:</div>
              <div className="font-bold">{recipientDisplayLabel}</div>
              <div>{schoolProfile.school_name || 'SMP Muhammadiyah 1 Gombong'}</div>
              <div>Di</div>
              <div className="pl-10">Tempat</div>
            </div>
          </div>

          {/* ISI SURAT CETAK */}
          <div className="pl-[94px] pr-1 text-[13px] leading-[1.6] text-justify space-y-3">
            <p className="font-bold italic text-left">{draft.opening_greeting}</p>
            <p style={{ textIndent: '36px' }}>{draft.opening_paragraph}</p>
            <p style={{ textIndent: '36px' }}>{draft.invitation_lead_paragraph}</p>

            <div className="pl-[36px] py-1 text-left">
              <table className="border-collapse text-[13px] leading-[1.55]">
                <tbody>
                  <tr>
                    <td className="w-[86px] align-top py-0.5">Hari</td>
                    <td className="w-[14px] align-top py-0.5">:</td>
                    <td className="align-top py-0.5 font-bold">{dayDisplayText}</td>
                  </tr>
                  <tr>
                    <td className="align-top py-0.5">Tanggal</td>
                    <td className="align-top py-0.5">:</td>
                    <td className="align-top py-0.5">{meetingDateLong}</td>
                  </tr>
                  <tr>
                    <td className="align-top py-0.5">Waktu</td>
                    <td className="align-top py-0.5">:</td>
                    <td className="align-top py-0.5">{timeDisplayText}</td>
                  </tr>
                  <tr>
                    <td className="align-top py-0.5">Agenda</td>
                    <td className="align-top py-0.5">:</td>
                    <td className="align-top py-0.5 font-bold">{currentMeeting.title}</td>
                  </tr>
                  <tr>
                    <td className="align-top py-0.5">Tempat</td>
                    <td className="align-top py-0.5">:</td>
                    <td className="align-top py-0.5">{currentMeeting.room}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <p style={{ textIndent: '36px' }}>{draft.closing_paragraph}</p>
            <p className="font-bold italic text-left">{draft.closing_greeting}</p>
          </div>

          {/* TTD QR CETAK */}
          <div className="flex justify-end mt-6 pr-6 text-[13px] leading-[1.4] page-break-inside-avoid">
            <div className="w-[255px] text-left">
              <div>Kepala Sekolah,</div>
              <div className="my-2.5 min-h-[82px] flex items-center">
                {isLetterSigned && qrDataUrl ? (
                  <div className="flex items-center gap-2.5">
                    <img
                      src={qrDataUrl}
                      alt="QR Verifikasi Kepala Sekolah"
                      className="w-[74px] h-[74px] object-contain border border-black p-0.5 bg-white shrink-0"
                    />
                    <div className="text-[9px] leading-tight font-sans">
                      <div className="font-bold uppercase">Ditandatangani Elektronik</div>
                      <div className="font-mono font-bold mt-0.5">{letterHeadSig?.verification_code}</div>
                      {letterHeadSig?.signed_at && (
                        <div className="mt-0.5">
                          {new Date(letterHeadSig.signed_at).toLocaleDateString('id-ID', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="h-[74px]" />
                )}
              </div>
              <div className="font-bold underline">
                {schoolProfile.headmaster_name || 'Kepala Sekolah'}
              </div>
              <div>NIY. {schoolProfile.headmaster_niy || '-'}</div>
            </div>
          </div>

          {draft.footnote_note.trim() && (
            <div className="mt-auto pt-8 text-[11.5px] leading-snug italic">
              <div>Keterangan:</div>
              <div className="whitespace-pre-line">{draft.footnote_note}</div>
            </div>
          )}
          </div>
        </div>

        {/* HALAMAN 2 CETAK (LAMPIRAN) */}
        {draft.recipient_mode === 'attached' && (
          <div
            className="w-full bg-white text-black px-8 py-4 flex flex-col"
            style={{ fontFamily: LETTER_BODY_FONT }}
          >
            <div className="border-b-2 border-black pb-2 mb-4 flex items-start justify-between gap-4 text-[11.5px]">
              <div className="min-w-0">
                <div className="font-bold uppercase text-[12.5px]">Lampiran Surat Undangan</div>
                <div>{schoolProfile.school_name || 'SMP Muhammadiyah 1 Gombong'}</div>
              </div>
              <table className="text-[11px] border-collapse shrink-0 max-w-[60%]">
                <tbody>
                  <tr>
                    <td className="pr-2 whitespace-nowrap align-top">Nomor</td>
                    <td className="pr-1 align-top">:</td>
                    <td className="font-bold whitespace-nowrap align-top">{draft.letter_number}</td>
                  </tr>
                  <tr>
                    <td className="pr-2 whitespace-nowrap align-top">Tanggal</td>
                    <td className="pr-1 align-top">:</td>
                    <td className="whitespace-nowrap align-top">{dispatchDateLong}</td>
                  </tr>
                  <tr>
                    <td className="pr-2 whitespace-nowrap align-top">Agenda</td>
                    <td className="pr-1 align-top">:</td>
                    <td className="font-bold align-top">{currentMeeting.title}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="text-[12.5px] font-bold uppercase text-center mb-2 tracking-wide">
              DAFTAR DEWAN GURU &amp; PEGAWAI YANG DIUNDANG
            </div>
            <div className="text-[11.5px] mb-3">
              Hari/Tanggal: <strong>{dayDisplayText}, {meetingDateLong}</strong> · Waktu: {timeDisplayText} · Tempat: {currentMeeting.room}
            </div>

            <table className="w-full border-collapse border border-black text-[11.5px]">
              <thead>
                <tr className="bg-gray-100 text-center font-bold">
                  <th className="border border-black py-1.5 px-2 w-10">No</th>
                  <th className="border border-black py-1.5 px-2.5 text-left">Nama Lengkap</th>
                  <th className="border border-black py-1.5 px-2.5 w-36 text-left">NIY</th>
                  <th className="border border-black py-1.5 px-2.5 text-left">Jabatan / Mapel</th>
                </tr>
              </thead>
              <tbody>
                {meetingTeachers.map((teacher, idx) => (
                  <tr key={teacher.id}>
                    <td className="border border-black py-1 px-2 text-center">{idx + 1}</td>
                    <td className="border border-black py-1 px-2.5 font-bold">{teacher.name}</td>
                    <td className="border border-black py-1 px-2.5">{teacher.niy || '-'}</td>
                    <td className="border border-black py-1 px-2.5">{teacher.role_title}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="flex justify-end mt-8 pr-6 text-[12.5px] leading-[1.4] page-break-inside-avoid">
              <div className="w-[245px] text-left">
                <div>
                  {schoolProfile.city || 'Kraksaan'}, {dispatchDateLong}
                </div>
                <div>Kepala Sekolah,</div>
                <div className="my-2 min-h-[70px] flex items-center">
                  {isLetterSigned && qrDataUrl ? (
                    <div className="flex items-center gap-2.5">
                      <img
                        src={qrDataUrl}
                        alt="QR Verifikasi Kepala Sekolah"
                        className="w-[66px] h-[66px] object-contain border border-black p-0.5 bg-white shrink-0"
                      />
                      <div className="text-[9px] leading-tight font-sans">
                        <div className="font-bold uppercase">Sah Elektronik</div>
                        <div className="font-mono font-bold">{letterHeadSig?.verification_code}</div>
                      </div>
                    </div>
                  ) : (
                    <div className="h-[66px]" />
                  )}
                </div>
                <div className="font-bold underline">
                  {schoolProfile.headmaster_name || 'Kepala Sekolah'}
                </div>
                <div>NIY. {schoolProfile.headmaster_niy || '-'}</div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
