import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Plus,
  Edit2,
  Trash2,
  CheckCircle,
  CheckCircle2,
  Clock,
  MapPin,
  User,
  FileEdit,
  X,
  Users,
  Tag,
  AlertCircle,
  Check,
  Lock,
  Unlock,
  RotateCcw,
} from 'lucide-react';
import { Meeting, Teacher } from '../types';
import {
  deleteMeeting,
  saveMeeting,
  completeMeetingAndMarkAbsent,
  getMeetingCategories,
  addMeetingCategory,
  deleteMeetingCategory,
  resetMeetingCategories,
  getMeetingRooms,
  addMeetingRoom,
  deleteMeetingRoom,
  resetMeetingRooms,
  sortMeetingsClosestFirst,
  toggleLockMeeting,
  getLocalDateString,
  extractMeetingTagsFromNotes,
} from '../lib/storage';
import { generateUUID } from '../lib/uuid';
import {
  getTeacherGroup,
  getGroupBadgeColor,
  sortTeachersStructuralFirst,
  getTeacherGroups,
  TeacherGroupType,
} from '../lib/teacherGroups';
import {
  getCachedInvitationLetterDraft,
  getDefaultLetterNumber,
  hasCachedInvitationLetterDraft,
  saveInvitationLetterDraft,
} from '../lib/invitationLetter';

interface MeetingsViewProps {
  meetings: Meeting[];
  teachers?: Teacher[];
  onRefresh: () => void;
  onSelectActiveMeeting: (id: string) => void;
}

export const MeetingsView: React.FC<MeetingsViewProps> = ({
  meetings,
  teachers = [],
  onRefresh,
  onSelectActiveMeeting,
}) => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingMeeting, setEditingMeeting] = useState<Meeting | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Categories management state
  const [categories, setCategories] = useState<string[]>(() => getMeetingCategories());
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [categoryMsg, setCategoryMsg] = useState<string | null>(null);
  const [isCustomCategoryMode, setIsCustomCategoryMode] = useState(false);

  // Dynamic meeting rooms management state
  const [rooms, setRooms] = useState<string[]>(() => getMeetingRooms());
  const [isRoomModalOpen, setIsRoomModalOpen] = useState(false);
  const [newRoomInput, setNewRoomInput] = useState('');
  const [roomMsg, setRoomMsg] = useState<string | null>(null);
  const [isCustomRoomMode, setIsCustomRoomMode] = useState(false);

  // Dynamic teacher groups state
  const [teacherGroups, setTeacherGroups] = useState<string[]>(() => getTeacherGroups());

  useEffect(() => {
    const handleGroupsUpdated = (e: CustomEvent<string[]>) => {
      setTeacherGroups(e.detail || getTeacherGroups());
    };
    const handleRoomsUpdated = (e: CustomEvent<string[]>) => {
      setRooms(e.detail || getMeetingRooms());
    };
    const handleCategoriesUpdated = (e: CustomEvent<string[]>) => {
      setCategories(e.detail || getMeetingCategories());
    };
    window.addEventListener('smp_teacher_groups_updated', handleGroupsUpdated as EventListener);
    window.addEventListener('smp_meeting_rooms_updated', handleRoomsUpdated as EventListener);
    window.addEventListener('smp_categories_updated', handleCategoriesUpdated as EventListener);
    return () => {
      window.removeEventListener('smp_teacher_groups_updated', handleGroupsUpdated as EventListener);
      window.removeEventListener('smp_meeting_rooms_updated', handleRoomsUpdated as EventListener);
      window.removeEventListener('smp_categories_updated', handleCategoriesUpdated as EventListener);
    };
  }, []);

  // Status notification
  const [actionSuccessMsg, setActionSuccessMsg] = useState<string | null>(null);

  // Delete confirmation modal state
  const [deleteTargetMeeting, setDeleteTargetMeeting] = useState<Meeting | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Complete meeting confirmation modal
  const [completingTargetMeeting, setCompletingTargetMeeting] = useState<Meeting | null>(null);
  const [isCompleting, setIsCompleting] = useState(false);

  const sortedTeachers = React.useMemo(() => sortTeachersStructuralFirst(teachers), [teachers]);
  const activeTeachers = React.useMemo(
    () => sortedTeachers.filter((t) => t.is_active),
    [sortedTeachers]
  );
  const sortedMeetings = React.useMemo(() => sortMeetingsClosestFirst(meetings), [meetings]);

  // Attendee picker filters
  const [attendeeSearch, setAttendeeSearch] = useState('');
  const [attendeeRoleFilter, setAttendeeRoleFilter] = useState('all');
  const [attendeeGroupFilter, setAttendeeGroupFilter] = useState('all');

  const [formData, setFormData] = useState<Omit<Meeting, 'id'>>(() => {
    const today = getLocalDateString();
    return {
      title: '',
      category: categories[0] || 'Rapat Dinas',
      meeting_date: today,
      letter_number: getDefaultLetterNumber(today),
      letter_date: today,
      start_time: '08:00',
      end_time: '11:00',
      room: rooms[0] || 'Aula Pertemuan Utama Yayasan',
      leader_name: activeTeachers[0]?.name || '',
      leader_niy: activeTeachers[0]?.niy || activeTeachers[0]?.nip || '',
      secretary_name: activeTeachers[1]?.name || '',
      secretary_niy: activeTeachers[1]?.niy || activeTeachers[1]?.nip || '',
      tolerance_minutes: 15,
      status: 'active',
      target_type: 'all',
      invited_teacher_ids: [],
      notes: '',
    };
  });

  const handleOpenAdd = () => {
    const today = getLocalDateString();
    setEditingMeeting(null);
    setFormError(null);
    setIsSaving(false);
    setAttendeeSearch('');
    setAttendeeRoleFilter('all');
    setAttendeeGroupFilter('all');
    setIsCustomCategoryMode(false);
    setIsCustomRoomMode(false);
    setFormData({
      title: '',
      category: categories[0] || 'Rapat Dinas',
      meeting_date: today,
      letter_number: getDefaultLetterNumber(today),
      letter_date: today,
      start_time: '08:00',
      end_time: '11:00',
      room: rooms[0] || 'Aula Pertemuan Utama Yayasan',
      leader_name: activeTeachers[0]?.name || '',
      leader_niy: activeTeachers[0]?.niy || activeTeachers[0]?.nip || '',
      secretary_name: activeTeachers[1]?.name || '',
      secretary_niy: activeTeachers[1]?.niy || activeTeachers[1]?.nip || '',
      tolerance_minutes: 15,
      status: 'active',
      target_type: 'all',
      invited_teacher_ids: [],
      notes: '',
    });
    setIsModalOpen(true);
  };

  const handleOpenEdit = (m: Meeting) => {
    const today = getLocalDateString();
    setEditingMeeting(m);
    setFormError(null);
    setIsSaving(false);
    setAttendeeSearch('');
    setAttendeeRoleFilter('all');
    setAttendeeGroupFilter('all');
    const categoryInList = categories.includes(m.category);
    setIsCustomCategoryMode(Boolean(m.category) && !categoryInList);
    const roomInList = rooms.includes(m.room);
    setIsCustomRoomMode(Boolean(m.room) && !roomInList);
    const activeIdSet = new Set(activeTeachers.map((t) => t.id));
    setFormData({
      title: m.title,
      category: m.category,
      meeting_date: m.meeting_date,
      letter_number:
        m.letter_number && m.letter_number !== '-'
          ? m.letter_number
          : getDefaultLetterNumber(m.letter_date || m.meeting_date || today),
      letter_date: m.letter_date || m.meeting_date || today,
      start_time: m.start_time,
      end_time: m.end_time,
      room: m.room,
      leader_name: m.leader_name,
      leader_niy: m.leader_niy || '',
      secretary_name: m.secretary_name || '',
      secretary_niy: m.secretary_niy || '',
      tolerance_minutes: m.tolerance_minutes,
      status: m.status,
      target_type: m.target_type || 'all',
      invited_teacher_ids:
        m.target_type === 'custom' && Array.isArray(m.invited_teacher_ids)
          ? m.invited_teacher_ids.filter((id) => activeIdSet.has(id))
          : [],
      notes: extractMeetingTagsFromNotes(m.notes || '').cleanNotes,
    });
    setIsModalOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTargetMeeting) return;
    setIsDeleting(true);
    await deleteMeeting(deleteTargetMeeting.id);
    setIsDeleting(false);
    setDeleteTargetMeeting(null);
    onRefresh();
  };

  const handleSetActive = async (m: Meeting) => {
    const updated: Meeting = { ...m, status: 'active' };
    await saveMeeting(updated);
    onSelectActiveMeeting(m.id);
    onRefresh();
  };

  const handleToggleLock = async (m: Meeting) => {
    const nextLocked = !m.is_locked;
    if (nextLocked) {
      const confirmLock = window.confirm(
        `Kunci agenda rapat "${m.title}"?\n\nSetelah dikunci, rapat disahkan secara resmi dan presensi baru ditutup demi integritas data dokumen kedinasan.`
      );
      if (!confirmLock) return;
    } else {
      const confirmUnlock = window.confirm(
        `Buka kunci agenda rapat "${m.title}"?\n\nPeringatan: Membuka kunci rapat yang sudah disahkan memungkinkan perubahan data kehadiran.`
      );
      if (!confirmUnlock) return;
    }

    await toggleLockMeeting(m.id, nextLocked);
    setActionSuccessMsg(
      nextLocked
        ? `Rapat "${m.title}" berhasil dikunci resmi (Status Disahkan & Dilindungi).`
        : `Kunci rapat "${m.title}" berhasil dibuka.`
    );
    setTimeout(() => setActionSuccessMsg(null), 4000);
    onRefresh();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    setFormError(null);
    const cleanTitle = formData.title.trim();
    const cleanLetterNumber = formData.letter_number?.trim() || '';
    const cleanLetterDate = formData.letter_date?.trim() || '';
    const cleanMeetingDate = formData.meeting_date?.trim() || '';
    const cleanCategory = formData.category.trim();
    const cleanRoom = formData.room.trim();
    const cleanLeaderName = formData.leader_name.trim();

    if (!cleanTitle) {
      setFormError('Nama / judul rapat/kegiatan wajib diisi.');
      return;
    }
    if (!cleanLetterNumber) {
      setFormError('Nomor Surat Dinas wajib diisi.');
      return;
    }
    if (!cleanLetterDate) {
      setFormError('Tanggal Surat wajib diisi.');
      return;
    }
    if (!cleanCategory) {
      setFormError('Kategori rapat wajib diisi.');
      return;
    }
    if (!cleanMeetingDate) {
      setFormError('Tanggal pelaksanaan rapat wajib diisi.');
      return;
    }
    if (!formData.start_time || !formData.end_time) {
      setFormError('Jam mulai dan jam selesai rapat wajib diisi.');
      return;
    }
    if (formData.end_time <= formData.start_time) {
      setFormError('Jam selesai rapat harus lebih akhir daripada jam mulai.');
      return;
    }
    if (!cleanRoom) {
      setFormError('Tempat / ruang rapat wajib diisi.');
      return;
    }
    if (!cleanLeaderName) {
      setFormError('Nama Pimpinan Rapat wajib diisi.');
      return;
    }

    const activeIdSet = new Set(activeTeachers.map((t) => t.id));
    const cleanedInvitedIds =
      formData.target_type === 'custom'
        ? Array.from(new Set((formData.invited_teacher_ids || []).filter((id) => activeIdSet.has(id))))
        : [];

    if (formData.target_type === 'custom' && cleanedInvitedIds.length === 0) {
      setFormError('Pilih minimal 1 guru aktif pada mode "Pilih Guru Tertentu".');
      return;
    }

    const clampedTolerance = Number.isFinite(formData.tolerance_minutes)
      ? Math.min(60, Math.max(0, Math.round(formData.tolerance_minutes)))
      : 15;

    const meetingToSave: Meeting = {
      id: editingMeeting ? editingMeeting.id : generateUUID(),
      ...formData,
      title: cleanTitle,
      category: cleanCategory,
      meeting_date: cleanMeetingDate,
      room: cleanRoom,
      leader_name: cleanLeaderName,
      leader_niy: formData.leader_niy?.trim() || '',
      secretary_name: formData.secretary_name?.trim() || '',
      secretary_niy: formData.secretary_niy?.trim() || '',
      tolerance_minutes: clampedTolerance,
      target_type: formData.target_type === 'custom' ? 'custom' : 'all',
      invited_teacher_ids: cleanedInvitedIds,
      letter_number: cleanLetterNumber,
      letter_date: cleanLetterDate,
      notes: extractMeetingTagsFromNotes(formData.notes || '').cleanNotes,
    };

    setIsSaving(true);
    try {
      const savedMeeting = await saveMeeting(meetingToSave);

      // Sinkronkan nomor & tanggal surat ke draft Surat Undangan hanya jika draft sudah pernah dibuat
      if (hasCachedInvitationLetterDraft(savedMeeting.id)) {
        try {
          const meetingTeachersList =
            savedMeeting.target_type === 'custom' && savedMeeting.invited_teacher_ids?.length
              ? activeTeachers.filter((t) => savedMeeting.invited_teacher_ids!.includes(t.id))
              : activeTeachers;
          const existingDraft = getCachedInvitationLetterDraft(
            savedMeeting,
            meetingTeachersList,
            teachers,
            savedMeeting.letter_date
          );
          await saveInvitationLetterDraft({
            ...existingDraft,
            letter_number: savedMeeting.letter_number || existingDraft.letter_number,
            dispatch_date: savedMeeting.letter_date || existingDraft.dispatch_date,
          });
        } catch {
          // abaikan jika sinkronisasi draft sekunder gagal
        }
      }

      // Ketika status rapat diset completed (selesai), otomatis ubah kehadiran yang belum hadir jadi Tidak Hadir
      if (savedMeeting.status === 'completed') {
        const res = await completeMeetingAndMarkAbsent(savedMeeting.id, teachers);
        setActionSuccessMsg(
          `Rapat selesai disimpan. ${res.updatedCount} guru yang belum presensi otomatis ditandai "Tidak Hadir".`
        );
        setTimeout(() => setActionSuccessMsg(null), 4000);
      } else {
        setActionSuccessMsg(
          editingMeeting
            ? `Agenda rapat "${savedMeeting.title}" berhasil diperbarui!`
            : `Agenda rapat baru "${savedMeeting.title}" berhasil dibuat dan disimpan!`
        );
        setTimeout(() => setActionSuccessMsg(null), 4000);
      }

      if (savedMeeting.status === 'active' || (!editingMeeting && meetings.length === 0)) {
        onSelectActiveMeeting(savedMeeting.id);
      }

      setIsModalOpen(false);
      onRefresh();
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      setFormError(`Gagal menyimpan rapat: ${errMsg}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleExecuteCompleteMeeting = async () => {
    if (!completingTargetMeeting) return;
    setIsCompleting(true);
    const res = await completeMeetingAndMarkAbsent(completingTargetMeeting.id, teachers);
    setIsCompleting(false);
    setCompletingTargetMeeting(null);
    setActionSuccessMsg(
      `Rapat "${completingTargetMeeting.title}" telah diselesaikan. Sebanyak ${res.updatedCount} guru yang belum presensi otomatis ditandai "Tidak Hadir".`
    );
    setTimeout(() => setActionSuccessMsg(null), 4000);
    onRefresh();
  };

  const handleAddCategorySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cat = newCategoryInput.trim();
    if (!cat) return;
    const updated = addMeetingCategory(cat);
    setCategories(updated);
    setFormData((prev) => ({ ...prev, category: cat }));
    setIsCustomCategoryMode(false);
    setNewCategoryInput('');
    setCategoryMsg(`Kategori "${cat}" berhasil ditambahkan!`);
    setTimeout(() => setCategoryMsg(null), 2500);
  };

  const handleDeleteCategoryClick = (cat: string) => {
    const updated = deleteMeetingCategory(cat);
    setCategories(updated);
    if (formData.category === cat) {
      setFormData((prev) => ({ ...prev, category: updated[0] || '' }));
    }
    setCategoryMsg(`Kategori "${cat}" dihapus.`);
    setTimeout(() => setCategoryMsg(null), 2500);
  };

  const handleResetCategoriesClick = () => {
    const updated = resetMeetingCategories();
    setCategories(updated);
    setCategoryMsg('Daftar kategori rapat dikembalikan ke setelan awal.');
    setTimeout(() => setCategoryMsg(null), 2500);
  };

  const handleAddRoomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const room = newRoomInput.trim();
    if (!room) return;
    const updated = addMeetingRoom(room);
    setRooms(updated);
    setFormData((prev) => ({ ...prev, room }));
    setIsCustomRoomMode(false);
    setNewRoomInput('');
    setRoomMsg(`Tempat rapat "${room}" berhasil ditambahkan!`);
    setTimeout(() => setRoomMsg(null), 2500);
  };

  const handleDeleteRoomClick = (room: string) => {
    const updated = deleteMeetingRoom(room);
    setRooms(updated);
    if (formData.room === room) {
      setFormData((prev) => ({ ...prev, room: updated[0] || '' }));
    }
    setRoomMsg(`Tempat rapat "${room}" dihapus.`);
    setTimeout(() => setRoomMsg(null), 2500);
  };

  const handleResetRoomsClick = () => {
    const updated = resetMeetingRooms();
    setRooms(updated);
    setRoomMsg('Daftar tempat rapat dikembalikan ke setelan awal.');
    setTimeout(() => setRoomMsg(null), 2500);
  };

  return (
    <div className="space-y-3 sm:space-y-5">
      {/* Header Bar */}
      <div className="bg-white dark:bg-[#072b2f] p-3 sm:p-4 rounded-xl border border-slate-200 dark:border-[#0f4950] shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-2.5 sm:gap-4">
        <div className="hidden md:block min-w-0">
          <h2 className="text-base lg:text-lg font-bold text-slate-900 dark:text-white">Agenda Rapat &amp; Kegiatan Yayasan</h2>
          <p className="text-xs text-slate-500 dark:text-teal-200/80 mt-0.5">
            Pimpinan rapat, notulis, tempat rapat, dan target peserta dapat diatur secara fleksibel.
          </p>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 w-full md:w-auto">
          <button
            onClick={handleOpenAdd}
            className="flex-1 md:flex-initial px-3 sm:px-4 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-white bg-teal-800 hover:bg-teal-700 dark:bg-teal-700 dark:hover:bg-teal-600 rounded-lg transition-colors shadow-xs flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>Agenda Baru</span>
          </button>

          {/* Menu Input & Kelola Tempat Rapat */}
          <button
            onClick={() => setIsRoomModalOpen(true)}
            className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-slate-700 dark:text-teal-100 bg-slate-100 dark:bg-[#0b383d] hover:bg-slate-200 dark:hover:bg-[#0f4950] border border-slate-300 dark:border-[#0f4950] rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            title="Kelola daftar tempat/ruang rapat dinamis"
          >
            <MapPin className="w-3.5 h-3.5 text-teal-800 dark:text-teal-300 shrink-0" />
            <span className="hidden sm:inline">Tempat Rapat</span>
            <span className="sm:hidden">Tempat</span>
          </button>

          {/* Menu Input & Kelola Kategori Rapat */}
          <button
            onClick={() => setIsCategoryModalOpen(true)}
            className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-slate-700 dark:text-teal-100 bg-slate-100 dark:bg-[#0b383d] hover:bg-slate-200 dark:hover:bg-[#0f4950] border border-slate-300 dark:border-[#0f4950] rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            title="Kelola daftar kategori rapat"
          >
            <Tag className="w-3.5 h-3.5 text-teal-800 dark:text-teal-300 shrink-0" />
            <span className="hidden sm:inline">Kategori Rapat</span>
            <span className="sm:hidden">Kategori</span>
          </button>
        </div>
      </div>

      {actionSuccessMsg && (
        <div className="p-2.5 sm:p-3.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 rounded-xl text-xs font-semibold flex items-center gap-2 animate-in fade-in">
          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>{actionSuccessMsg}</span>
        </div>
      )}

      {/* Meeting Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-5">
        {sortedMeetings.map((m) => {
          const isActive = m.status === 'active';
          const isCompleted = m.status === 'completed';
          const isCustom = m.target_type === 'custom' && Array.isArray(m.invited_teacher_ids) && m.invited_teacher_ids.length > 0;

          return (
            <div
              key={m.id}
              className={`p-5 rounded-xl border shadow-xs flex flex-col justify-between transition-all ${
                isActive
                  ? 'border-teal-500 bg-white dark:bg-[#072b2f] ring-2 ring-teal-500/30'
                  : isCompleted
                  ? 'border-slate-200 dark:border-[#0f4950]/60 bg-slate-50/60 dark:bg-[#031e21]/70'
                  : 'border-slate-200 dark:border-[#0f4950] bg-white dark:bg-[#072b2f] hover:border-teal-400 dark:hover:border-teal-600'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-1 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-bold text-teal-900 dark:text-teal-200 bg-teal-50 dark:bg-[#031e21] border border-teal-200 dark:border-teal-800/80 px-2 py-0.5 rounded">
                      {m.category}
                    </span>
                    {m.is_locked && (
                      <span className="text-[10px] font-bold text-amber-900 dark:text-amber-200 bg-amber-100 dark:bg-amber-950/80 border border-amber-300 dark:border-amber-700 px-2 py-0.5 rounded flex items-center gap-1 shadow-2xs">
                        <Lock className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                        <span>Terkunci (Disahkan)</span>
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded ${
                      m.status === 'active'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        : m.status === 'upcoming'
                        ? 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300'
                        : 'bg-slate-200 text-slate-700 dark:bg-[#031e21] dark:text-teal-300/70 border dark:border-[#0f4950]'
                    }`}
                  >
                    {m.status === 'completed' ? 'Selesai' : m.status}
                  </span>
                </div>

                <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-snug line-clamp-2">
                  {m.title}
                </h3>

                <div className="space-y-1.5 text-xs text-slate-600 dark:text-teal-100/80">
                  {m.letter_number && m.letter_number !== '-' && (
                    <div className="flex items-center gap-2">
                      <FileEdit className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                      <span className="font-mono text-[11px] font-semibold text-slate-800 dark:text-teal-200 truncate">
                        No: {m.letter_number}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <Calendar className="w-3.5 h-3.5 text-slate-400 dark:text-teal-400 shrink-0" />
                    <span>{m.meeting_date}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5 text-slate-400 dark:text-teal-400 shrink-0" />
                    <span className="font-mono">{m.start_time?.slice(0, 5) || m.start_time} - {m.end_time?.slice(0, 5) || m.end_time} WIB</span>
                    <span className="text-[10px] text-slate-400 dark:text-teal-300/70">({m.tolerance_minutes}m toleransi)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 dark:text-teal-400 shrink-0" />
                    <span className="truncate">{m.room}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Users className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                    <span>
                      {isCustom ? (
                        <span className="font-semibold text-teal-900 dark:text-teal-200 bg-teal-50 dark:bg-[#031e21] px-1.5 py-0.5 rounded border border-teal-200 dark:border-teal-800">
                          {m.invited_teacher_ids!.length} Peserta Khusus
                        </span>
                      ) : (
                        <span>Semua Guru ({activeTeachers.length})</span>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <User className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                    <span className="truncate">
                      Pimpinan: <strong className="text-slate-800 dark:text-white">{m.leader_name}</strong> {m.leader_niy ? `(${m.leader_niy})` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <FileEdit className="w-3.5 h-3.5 text-slate-400 dark:text-teal-400 shrink-0" />
                    <span className="truncate">
                      Notulis: <strong className="text-slate-800 dark:text-white">{m.secretary_name || '-'}</strong> {m.secretary_niy ? `(${m.secretary_niy})` : ''}
                    </span>
                  </div>
                </div>

                {m.notes && (
                  <p className="text-[11px] text-slate-500 dark:text-teal-200/80 bg-slate-50 dark:bg-[#031e21] p-2 rounded border border-slate-100 dark:border-[#0f4950] line-clamp-2">
                    {m.notes}
                  </p>
                )}
              </div>

              {/* Card Footer Actions */}
              <div className="pt-4 mt-4 border-t border-slate-100 dark:border-[#0f4950] flex items-center justify-between gap-2">
                <div>
                  {isCompleted ? (
                    <span className="text-xs font-semibold text-slate-500 dark:text-teal-300/70 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 text-slate-400 dark:text-teal-400" />
                      <span>Selesai (Ditutup)</span>
                    </span>
                  ) : isActive ? (
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        <span>Aktif</span>
                      </span>
                      <button
                        onClick={() => setCompletingTargetMeeting(m)}
                        className="text-[11px] font-bold text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/40 border border-amber-200 dark:border-amber-800 px-2.5 py-1 rounded-md flex items-center gap-1 transition-colors"
                        title="Selesaikan rapat & otomatis tandai belum hadir jadi Tidak Hadir"
                      >
                        <CheckCircle2 className="w-3 h-3 text-amber-700 dark:text-amber-400" />
                        <span>Selesaikan</span>
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleSetActive(m)}
                        className="text-xs font-semibold text-teal-800 dark:text-teal-300 hover:text-teal-600 flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        <span>Aktifkan</span>
                      </button>
                      <button
                        onClick={() => setCompletingTargetMeeting(m)}
                        disabled={m.status === 'upcoming'}
                        title={m.status === 'upcoming' ? 'Rapat belum dimulai (Upcoming)' : 'Selesaikan rapat'}
                        className="text-[11px] font-medium text-slate-500 dark:text-teal-300/70 hover:text-slate-800 dark:hover:text-teal-100 underline disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        Selesaikan
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  {/* Lock / Unlock Toggle Button */}
                  <button
                    onClick={() => handleToggleLock(m)}
                    disabled={m.status === 'upcoming' && !m.is_locked}
                    className={`p-1.5 rounded transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
                      m.is_locked
                        ? 'text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/60'
                        : 'text-slate-400 hover:text-slate-700 dark:hover:text-teal-200 hover:bg-slate-100 dark:hover:bg-[#0b383d]'
                    }`}
                    title={
                      m.status === 'upcoming' && !m.is_locked
                        ? 'Kunci tidak aktif selama rapat berstatus Upcoming'
                        : m.is_locked
                        ? 'Buka Kunci Rapat'
                        : 'Kunci Rapat (Lindungi Integritas Pengesahan)'
                    }
                  >
                    {m.is_locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                  </button>

                  <button
                    onClick={() => {
                      if (m.is_locked) {
                        if (!window.confirm(`Rapat "${m.title}" telah disahkan & terkunci resmi. Tetap ingin mengedit agenda ini?`)) {
                          return;
                        }
                      }
                      handleOpenEdit(m);
                    }}
                    className="p-1.5 text-slate-500 dark:text-teal-300 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#0b383d] rounded"
                    title={m.is_locked ? 'Edit Rapat (Terkunci)' : 'Edit Rapat'}
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>

                  <button
                    onClick={() => {
                      if (m.is_locked) {
                        alert(`Rapat "${m.title}" telah disahkan secara resmi dan terkunci. Buka kunci terlebih dahulu jika ingin menghapusnya.`);
                        return;
                      }
                      setDeleteTargetMeeting(m);
                    }}
                    className={`p-1.5 rounded ${
                      m.is_locked
                        ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed opacity-60'
                        : 'text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40'
                    }`}
                    title={m.is_locked ? 'Tidak dapat dihapus (Rapat Terkunci)' : 'Hapus Rapat'}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal Tambah / Edit Rapat */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 dark:bg-black/80 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#072b2f] rounded-xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200 dark:border-[#0f4950] max-h-[92vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-[#0f4950] flex items-center justify-between bg-slate-50 dark:bg-[#031e21]">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {editingMeeting ? 'Edit Agenda Rapat' : 'Buat Agenda Rapat Baru'}
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 dark:text-teal-400 hover:text-slate-600 dark:hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 overflow-y-auto space-y-4 text-xs flex-1">
              {formError && (
                <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-800 dark:text-red-200 rounded-lg text-xs font-medium">
                  {formError}
                </div>
              )}
              <div>
                <label className="block font-semibold text-slate-700 dark:text-teal-100 mb-1">
                  Nama / Agenda Kegiatan *
                </label>
                <input
                  type="text"
                  required
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  placeholder="Contoh: Rapat Koordinasi Kurikulum & Disiplin Guru"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-[#0f4950] rounded-lg bg-white dark:bg-[#031e21] text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-600 focus:outline-hidden"
                />
              </div>

              {/* Nomor Surat Dinas & Tanggal Dikeluarkan Surat (Satu sumber untuk Surat Undangan & Ekspedisi) */}
              <div className="p-3 bg-slate-50 dark:bg-[#042024] rounded-xl border border-slate-200 dark:border-[#0f4950] space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 dark:text-teal-100 mb-1">
                      Nomor Surat Dinas *
                    </label>
                    <input
                      type="text"
                      required
                      value={formData.letter_number || ''}
                      onChange={(e) => setFormData({ ...formData, letter_number: e.target.value })}
                      placeholder="Contoh: 113/SMP.DWK/A-01/XII/2026"
                      className="w-full px-3 py-2 border border-slate-300 dark:border-[#0f4950] rounded-lg bg-white dark:bg-[#031e21] text-slate-900 dark:text-white font-mono text-xs focus:ring-2 focus:ring-teal-600 focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-teal-100 mb-1">
                      Tanggal Surat *
                    </label>
                    <input
                      type="date"
                      required
                      value={formData.letter_date || ''}
                      onChange={(e) => {
                        const nextDate = e.target.value;
                        setFormData((prev) => {
                          const shouldUpdateDefaultNum =
                            !prev.letter_number || prev.letter_number.startsWith('???/');
                          return {
                            ...prev,
                            letter_date: nextDate,
                            letter_number: shouldUpdateDefaultNum
                              ? getDefaultLetterNumber(nextDate || prev.meeting_date)
                              : prev.letter_number,
                          };
                        });
                      }}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-[#0f4950] rounded-lg bg-white dark:bg-[#031e21] text-slate-900 dark:text-white text-xs focus:ring-2 focus:ring-teal-600 focus:outline-hidden"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-teal-200/70">
                  Nomor dan tanggal surat ini otomatis menjadi acuan (read-only) pada menu Surat Undangan &amp; Buku Ekspedisi.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block font-semibold text-slate-700 dark:text-teal-100">Kategori</label>
                    <button
                      type="button"
                      onClick={() => setIsCategoryModalOpen(true)}
                      className="text-[10px] text-teal-700 dark:text-teal-300 hover:underline font-semibold cursor-pointer"
                    >
                      + Kelola Kategori
                    </button>
                  </div>
                  <select
                    value={isCustomCategoryMode ? '__custom__' : (categories.includes(formData.category) ? formData.category : '__custom__')}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__custom__') {
                        setIsCustomCategoryMode(true);
                        if (categories.includes(formData.category)) {
                          setFormData({ ...formData, category: '' });
                        }
                      } else {
                        setIsCustomCategoryMode(false);
                        setFormData({ ...formData, category: val });
                      }
                    }}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-[#0f4950] rounded-lg focus:ring-2 focus:ring-teal-600 focus:outline-hidden bg-white dark:bg-[#031e21] text-slate-900 dark:text-white cursor-pointer"
                  >
                    {categories.map((c) => (
                      <option key={c} value={c} className="bg-white dark:bg-[#072b2f] text-slate-900 dark:text-white">
                        {c}
                      </option>
                    ))}
                    <option value="__custom__" className="bg-white dark:bg-[#072b2f] text-teal-700 dark:text-teal-300 font-semibold">
                      + Ketik Kategori Lainnya (Kustom)...
                    </option>
                  </select>

                  {(isCustomCategoryMode || (!categories.includes(formData.category) && formData.category !== '')) && (
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <input
                        type="text"
                        required
                        value={formData.category}
                        onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                        placeholder="Ketik nama kategori rapat lainnya..."
                        className="flex-1 min-w-0 px-3 py-1.5 border border-teal-400 dark:border-teal-700 rounded-lg bg-white dark:bg-[#031e21] text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-600 focus:outline-hidden"
                      />
                      {formData.category.trim() && !categories.includes(formData.category.trim()) && (
                        <button
                          type="button"
                          onClick={() => {
                            const updated = addMeetingCategory(formData.category.trim());
                            setCategories(updated);
                            setIsCustomCategoryMode(false);
                          }}
                          className="px-2.5 py-1.5 bg-teal-700 hover:bg-teal-600 text-white rounded-lg text-[10.5px] font-semibold shrink-0 cursor-pointer"
                          title="Simpan kategori ini ke daftar kategori rapat"
                        >
                          Simpan ke Daftar
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-teal-100 mb-1">Tanggal</label>
                  <input
                    type="date"
                    required
                    value={formData.meeting_date}
                    onChange={(e) => setFormData({ ...formData, meeting_date: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-[#0f4950] rounded-lg bg-white dark:bg-[#031e21] text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-600 focus:outline-hidden"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-teal-100 mb-1">Mulai (WIB)</label>
                  <input
                    type="time"
                    required
                    value={formData.start_time}
                    onChange={(e) => setFormData({ ...formData, start_time: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-[#0f4950] rounded-lg bg-white dark:bg-[#031e21] text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-600 focus:outline-hidden font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-teal-100 mb-1">Selesai (WIB)</label>
                  <input
                    type="time"
                    required
                    value={formData.end_time}
                    onChange={(e) => setFormData({ ...formData, end_time: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-[#0f4950] rounded-lg bg-white dark:bg-[#031e21] text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-600 focus:outline-hidden font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-teal-100 mb-1">Toleransi (Menit)</label>
                  <input
                    type="number"
                    min="0"
                    max="60"
                    value={formData.tolerance_minutes}
                    onChange={(e) => setFormData({ ...formData, tolerance_minutes: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-[#0f4950] rounded-lg bg-white dark:bg-[#031e21] text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-600 focus:outline-hidden font-mono"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block font-semibold text-slate-700 dark:text-teal-100">Tempat / Ruang</label>
                  <button
                    type="button"
                    onClick={() => setIsRoomModalOpen(true)}
                    className="text-[10px] text-teal-700 dark:text-teal-300 hover:underline font-semibold cursor-pointer"
                  >
                    + Kelola Tempat
                  </button>
                </div>

                <select
                  value={isCustomRoomMode ? '__custom__' : (rooms.includes(formData.room) ? formData.room : '__custom__')}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '__custom__') {
                      setIsCustomRoomMode(true);
                      if (rooms.includes(formData.room)) {
                        setFormData({ ...formData, room: '' });
                      }
                    } else {
                      setIsCustomRoomMode(false);
                      setFormData({ ...formData, room: val });
                    }
                  }}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-[#0f4950] rounded-lg focus:ring-2 focus:ring-teal-600 focus:outline-hidden bg-white dark:bg-[#031e21] text-slate-900 dark:text-white cursor-pointer"
                >
                  {rooms.map((rm) => (
                    <option key={rm} value={rm} className="bg-white dark:bg-[#072b2f] text-slate-900 dark:text-white">
                      {rm}
                    </option>
                  ))}
                  <option value="__custom__" className="bg-white dark:bg-[#072b2f] text-teal-700 dark:text-teal-300 font-semibold">
                    + Ketik Tempat Lainnya (Kustom)...
                  </option>
                </select>

                {(isCustomRoomMode || (!rooms.includes(formData.room) && formData.room !== '')) && (
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      required
                      value={formData.room}
                      onChange={(e) => setFormData({ ...formData, room: e.target.value })}
                      placeholder="Ketik nama ruangan atau lokasi rapat lainnya..."
                      className="flex-1 px-3 py-2 border border-teal-400 dark:border-teal-700 rounded-lg bg-white dark:bg-[#031e21] text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-600 focus:outline-hidden"
                    />
                    {formData.room.trim() && !rooms.includes(formData.room.trim()) && (
                      <button
                        type="button"
                        onClick={() => {
                          const updated = addMeetingRoom(formData.room.trim());
                          setRooms(updated);
                          setIsCustomRoomMode(false);
                        }}
                        className="px-3 py-2 bg-teal-700 hover:bg-teal-600 text-white rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer"
                        title="Simpan lokasi ini ke daftar tempat rapat"
                      >
                        Simpan ke Daftar
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Pimpinan Rapat (Nama & NIY) */}
              <div className="p-3.5 bg-teal-50/70 dark:bg-[#042024] rounded-xl border border-teal-200 dark:border-[#0f4950] space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                  <span className="font-bold text-teal-900 dark:text-teal-200 block text-[11px] uppercase tracking-wide">
                    Pimpinan Rapat (Tampil di Tanda Tangan SPJ Laporan)
                  </span>
                  {activeTeachers.length > 0 && (
                    <select
                      value=""
                      onChange={(e) => {
                        const t = activeTeachers.find((x) => x.id === e.target.value);
                        if (t) {
                          setFormData((prev) => ({
                            ...prev,
                            leader_name: t.name,
                            leader_niy: t.niy || t.nip || '',
                          }));
                        }
                      }}
                      className="text-[11px] px-2 py-1 bg-white dark:bg-[#031e21] border border-teal-300 dark:border-[#0f4950] rounded text-teal-950 dark:text-white font-medium w-full sm:w-auto max-w-full sm:max-w-xs truncate min-w-0 cursor-pointer"
                    >
                      <option value="" disabled>-- Pilih Pimpinan Rapat --</option>
                      {activeTeachers.map((t) => (
                        <option key={t.id} value={t.id} className="bg-white dark:bg-[#072b2f]">
                          {t.name} ({t.niy || t.nip || '-'}) - {t.role_title}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-teal-200/80 mb-1">Nama Pimpinan Rapat *</label>
                    <input
                      type="text"
                      required
                      value={formData.leader_name}
                      onChange={(e) => setFormData({ ...formData, leader_name: e.target.value })}
                      placeholder="Nama Pimpinan Rapat"
                      className="w-full px-3 py-1.5 border border-slate-300 dark:border-[#0f4950] rounded-lg bg-white dark:bg-[#031e21] text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-600 focus:outline-hidden font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-teal-200/80 mb-1">NIY Pimpinan Rapat</label>
                    <input
                      type="text"
                      value={formData.leader_niy || ''}
                      onChange={(e) => setFormData({ ...formData, leader_niy: e.target.value })}
                      placeholder="Contoh: YHB-1994-001"
                      className="w-full px-3 py-1.5 border border-slate-300 dark:border-[#0f4950] rounded-lg bg-white dark:bg-[#031e21] text-slate-900 dark:text-white font-mono focus:ring-2 focus:ring-teal-600 focus:outline-hidden"
                    />
                  </div>
                </div>
              </div>

              {/* Notulis Rapat (Nama & NIY) */}
              <div className="p-3.5 bg-slate-50 dark:bg-[#042024] rounded-xl border border-slate-200 dark:border-[#0f4950] space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                  <span className="font-bold text-slate-800 dark:text-teal-200 block text-[11px] uppercase tracking-wide">
                    Notulis / Panitia Rapat
                  </span>
                  {activeTeachers.length > 0 && (
                    <select
                      value=""
                      onChange={(e) => {
                        const t = activeTeachers.find((x) => x.id === e.target.value);
                        if (t) {
                          setFormData((prev) => ({
                            ...prev,
                            secretary_name: t.name,
                            secretary_niy: t.niy || t.nip || '',
                          }));
                        }
                      }}
                      className="text-[11px] px-2 py-1 bg-white dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded text-slate-800 dark:text-white font-medium w-full sm:w-auto max-w-full sm:max-w-xs truncate min-w-0 cursor-pointer"
                    >
                      <option value="" disabled>-- Pilih Notulis Rapat --</option>
                      {activeTeachers.map((t) => (
                        <option key={t.id} value={t.id} className="bg-white dark:bg-[#072b2f]">
                          {t.name} ({t.niy || t.nip || '-'}) - {t.role_title}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-teal-200/80 mb-1">Nama Notulis</label>
                    <input
                      type="text"
                      value={formData.secretary_name || ''}
                      onChange={(e) => setFormData({ ...formData, secretary_name: e.target.value })}
                      placeholder="Nama Notulis Rapat Ini"
                      className="w-full px-3 py-1.5 border border-slate-300 dark:border-[#0f4950] rounded-lg bg-white dark:bg-[#031e21] text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-600 focus:outline-hidden font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-teal-200/80 mb-1">NIY Notulis</label>
                    <input
                      type="text"
                      value={formData.secretary_niy || ''}
                      onChange={(e) => setFormData({ ...formData, secretary_niy: e.target.value })}
                      placeholder="Contoh: YHB-2008-028"
                      className="w-full px-3 py-1.5 border border-slate-300 dark:border-[#0f4950] rounded-lg bg-white dark:bg-[#031e21] text-slate-900 dark:text-white font-mono focus:ring-2 focus:ring-teal-600 focus:outline-hidden"
                    />
                  </div>
                </div>
              </div>

              {/* TARGET PESERTA RAPAT (SEMUA vs PILIH GURU TERTENTU) */}
              <div className="p-4 bg-slate-50 dark:bg-[#042024] rounded-xl border border-slate-200 dark:border-[#0f4950] space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <label className="block font-bold text-slate-800 dark:text-white text-xs uppercase tracking-wide">
                      Target Peserta Rapat
                    </label>
                    <p className="text-[11px] text-slate-500 dark:text-teal-200/70">
                      Tentukan apakah agenda ini wajib untuk seluruh guru atau kelompok peserta tertentu
                    </p>
                  </div>
                  <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-teal-100 dark:bg-[#031e21] text-teal-900 dark:text-teal-200 border border-teal-200 dark:border-teal-800">
                    {formData.target_type === 'all'
                      ? `Semua Guru (${activeTeachers.length})`
                      : `${(formData.invited_teacher_ids || []).filter((id) => activeTeachers.some((t) => t.id === id)).length} Terpilih`}
                  </span>
                </div>

                {/* Segmented Switch */}
                <div className="grid grid-cols-2 gap-2 p-1 bg-slate-200/70 dark:bg-[#031e21] rounded-lg border dark:border-[#0f4950]">
                  <button
                    type="button"
                    onClick={() =>
                      setFormData((prev) => ({
                        ...prev,
                        target_type: 'all',
                        invited_teacher_ids: [],
                      }))
                    }
                    className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors ${
                      formData.target_type === 'all'
                        ? 'bg-white dark:bg-[#0b383d] text-teal-900 dark:text-teal-200 shadow-xs'
                        : 'text-slate-600 dark:text-teal-200/70 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Semua Guru ({activeTeachers.length})
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setFormData((prev) => {
                        const existingValid = (prev.invited_teacher_ids || []).filter((id) =>
                          activeTeachers.some((t) => t.id === id)
                        );
                        return {
                          ...prev,
                          target_type: 'custom',
                          invited_teacher_ids:
                            existingValid.length > 0 ? existingValid : activeTeachers.map((t) => t.id),
                        };
                      })
                    }
                    className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors ${
                      formData.target_type === 'custom'
                        ? 'bg-white dark:bg-[#0b383d] text-teal-900 dark:text-teal-200 shadow-xs'
                        : 'text-slate-600 dark:text-teal-200/70 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Pilih Guru Tertentu
                  </button>
                </div>

                {/* Selective Attendee Picker */}
                {formData.target_type === 'custom' && (
                  <div className="space-y-3 pt-1 animate-in fade-in duration-150">
                    {/* Quick Select by Group Buttons */}
                    <div className="bg-slate-100/80 dark:bg-[#031e21] p-2.5 rounded-xl border border-slate-200 dark:border-[#0f4950] space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-bold text-slate-700 dark:text-teal-200 uppercase tracking-wide">
                          Pilih Cepat Berdasarkan Kelompok:
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setFormData((prev) => ({
                                ...prev,
                                invited_teacher_ids: activeTeachers.map((t) => t.id),
                              }))
                            }
                            className="text-teal-700 dark:text-teal-300 hover:underline font-bold"
                          >
                            Semua ({activeTeachers.length})
                          </button>
                          <span className="text-slate-300 dark:text-teal-700">·</span>
                          <button
                            type="button"
                            onClick={() =>
                              setFormData((prev) => ({
                                ...prev,
                                invited_teacher_ids: [],
                              }))
                            }
                            className="text-rose-600 dark:text-rose-400 hover:underline font-bold"
                          >
                            Kosongkan
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {teacherGroups.map((grp) => {
                          const groupTeachers = sortedTeachers.filter((t) => t.is_active && getTeacherGroup(t) === grp);
                          if (groupTeachers.length === 0) return null;

                          const groupIds = groupTeachers.map((t) => t.id);
                          const currentSelected = formData.invited_teacher_ids || [];
                          const allInGroupSelected = groupIds.every((id) => currentSelected.includes(id));
                          const countInGroupSelected = groupIds.filter((id) => currentSelected.includes(id)).length;

                          return (
                            <button
                              key={grp}
                              type="button"
                              onClick={() => {
                                setFormData((prev) => {
                                  const current = prev.invited_teacher_ids || [];
                                  if (allInGroupSelected) {
                                    // Deselect this group
                                    const next = current.filter((id) => !groupIds.includes(id));
                                    return { ...prev, invited_teacher_ids: next };
                                  } else {
                                    // Select all in this group
                                    const next = Array.from(new Set([...current, ...groupIds]));
                                    return { ...prev, invited_teacher_ids: next };
                                  }
                                });
                              }}
                              className={`px-2.5 py-1 text-[11px] rounded-lg font-semibold border transition-all cursor-pointer flex items-center gap-1.5 ${
                                allInGroupSelected
                                  ? 'bg-teal-800 text-white border-teal-800 shadow-xs'
                                  : countInGroupSelected > 0
                                  ? 'bg-teal-50 dark:bg-[#0b383d] text-teal-900 dark:text-teal-200 border-teal-400 dark:border-teal-700 font-bold'
                                  : 'bg-white dark:bg-[#072b2f] text-slate-700 dark:text-teal-200 border-slate-300 dark:border-[#0f4950] hover:bg-slate-50 dark:hover:bg-[#0b383d]'
                              }`}
                            >
                              <span>{grp}</span>
                              <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                                allInGroupSelected
                                  ? 'bg-teal-950 text-teal-200'
                                  : 'bg-slate-200 dark:bg-[#031e21] text-slate-700 dark:text-teal-300'
                              }`}>
                                {countInGroupSelected}/{groupTeachers.length}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Filter Tabs & Search */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setAttendeeGroupFilter('all')}
                          className={`px-2.5 py-1 text-[11px] rounded-md font-semibold border cursor-pointer ${
                            attendeeGroupFilter === 'all'
                              ? 'bg-teal-800 text-white border-teal-800'
                              : 'bg-white dark:bg-[#031e21] text-slate-600 dark:text-teal-200 border-slate-300 dark:border-[#0f4950]'
                          }`}
                        >
                          Semua Kelompok
                        </button>
                        {teacherGroups.map((grp: string) => (
                          <button
                            key={grp}
                            type="button"
                            onClick={() => setAttendeeGroupFilter(grp)}
                            className={`px-2.5 py-1 text-[11px] rounded-md font-medium border cursor-pointer ${
                              attendeeGroupFilter === grp
                                ? 'bg-teal-800 text-white border-teal-800'
                                : 'bg-white dark:bg-[#031e21] text-slate-600 dark:text-teal-200 border-slate-300 dark:border-[#0f4950]'
                            }`}
                          >
                            {grp}
                          </button>
                        ))}
                      </div>

                      <input
                        type="text"
                        value={attendeeSearch}
                        onChange={(e) => setAttendeeSearch(e.target.value)}
                        placeholder="Cari nama guru, NIY, jabatan, atau mapel..."
                        className="w-full px-3 py-1.5 text-xs border border-slate-300 dark:border-[#0f4950] rounded-lg bg-white dark:bg-[#031e21] text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-teal-300/60 focus:ring-2 focus:ring-teal-600 focus:outline-hidden"
                      />
                    </div>

                    {/* Checklist of teachers sorted structural-first */}
                    <div className="max-h-56 overflow-y-auto space-y-1 p-2 bg-white dark:bg-[#031e21] rounded-xl border border-slate-200 dark:border-[#0f4950]">
                      {sortedTeachers
                        .filter((t) => t.is_active)
                        .filter((t) => {
                          const grp = getTeacherGroup(t);
                          if (attendeeGroupFilter !== 'all' && grp !== attendeeGroupFilter) return false;
                          if (!attendeeSearch) return true;
                          const q = attendeeSearch.toLowerCase();
                          return (
                            t.name.toLowerCase().includes(q) ||
                            (t.niy || t.nip || '').toLowerCase().includes(q) ||
                            t.role_title.toLowerCase().includes(q) ||
                            grp.toLowerCase().includes(q)
                          );
                        })
                        .map((t) => {
                          const isChecked = (formData.invited_teacher_ids || []).includes(t.id);
                          const grp = getTeacherGroup(t);
                          const badgeColor = getGroupBadgeColor(grp);

                          return (
                            <label
                              key={t.id}
                              className={`p-2.5 rounded-lg border flex items-center justify-between text-xs cursor-pointer transition-colors ${
                                isChecked
                                  ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-950/60 text-slate-900 dark:text-white'
                                  : 'border-slate-200 dark:border-[#0f4950]/80 text-slate-600 dark:text-teal-200/80 hover:bg-slate-50 dark:hover:bg-[#072b2f]'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0 pr-2">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => {
                                    const currentList = formData.invited_teacher_ids || [];
                                    const nextList = isChecked
                                      ? currentList.filter((id) => id !== t.id)
                                      : [...currentList, t.id];
                                    setFormData((prev) => ({ ...prev, invited_teacher_ids: nextList }));
                                  }}
                                  className="w-4 h-4 text-teal-600 rounded border-slate-300 focus:ring-teal-500 cursor-pointer"
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-bold truncate text-slate-900 dark:text-white">{t.name}</span>
                                    <span className={`text-[10px] px-1.5 py-0.5 rounded font-semibold border ${badgeColor.bg} ${badgeColor.text} ${badgeColor.border}`}>
                                      {grp}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-slate-500 dark:text-teal-300/80 font-mono mt-0.5">
                                    NIY. {t.niy || t.nip || '-'} · <span className="font-sans font-medium text-slate-700 dark:text-teal-200">{t.role_title}</span>
                                  </p>
                                </div>
                              </div>
                              <span className="text-[10px] text-slate-400 dark:text-teal-400/80 shrink-0 hidden sm:inline-block">{t.rank_group}</span>
                            </label>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-teal-100 mb-1">Status Kegiatan</label>
                <select
                  value={formData.status}
                  onChange={(e) => setFormData({ ...formData, status: e.target.value as Meeting['status'] })}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-[#0f4950] rounded-lg focus:ring-2 focus:ring-teal-600 focus:outline-hidden bg-white dark:bg-[#031e21] text-slate-900 dark:text-white"
                >
                  <option value="active" className="bg-white dark:bg-[#072b2f]">Active (Sedang Berlangsung & Pemindaian Dibuka)</option>
                  <option value="upcoming" className="bg-white dark:bg-[#072b2f]">Upcoming (Jadwal Mendatang)</option>
                  <option value="completed" className="bg-white dark:bg-[#072b2f]">Completed (Selesai - Otomatis ubah belum hadir jadi Tidak Hadir)</option>
                </select>
                {formData.status === 'completed' && (
                  <p className="text-[11px] text-amber-800 dark:text-amber-200 mt-1.5 flex items-center gap-1.5 font-medium bg-amber-50 dark:bg-amber-950/60 p-2 rounded-lg border border-amber-200 dark:border-amber-800">
                    <AlertCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>Saat disimpan, seluruh guru peserta yang belum presensi akan otomatis ditandai status "Tidak Hadir".</span>
                  </p>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-teal-100 mb-1">Catatan / Pokok Bahasan</label>
                <textarea
                  rows={2}
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  placeholder="Catatan agenda atau instruksi untuk peserta..."
                  className="w-full px-3 py-2 border border-slate-300 dark:border-[#0f4950] rounded-lg bg-white dark:bg-[#031e21] text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-600 focus:outline-hidden"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-[#0f4950] flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 bg-slate-200 dark:bg-[#0b383d] hover:bg-slate-300 dark:hover:bg-[#0f4950] rounded-lg text-slate-700 dark:text-teal-100 font-medium transition-colors disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 bg-teal-800 hover:bg-teal-700 text-white rounded-lg font-semibold shadow-xs transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isSaving ? 'Menyimpan...' : 'Simpan Agenda'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL SELESAIKAN RAPAT & TANDAI TIDAK HADIR */}
      {completingTargetMeeting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 dark:bg-black/80 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white dark:bg-[#072b2f] rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200 dark:border-[#0f4950] p-6 space-y-4">
            <div className="w-12 h-12 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-700 dark:text-amber-300 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>

            <div className="text-center space-y-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Selesaikan Agenda Rapat?
              </h3>
              <p className="text-xs text-slate-600 dark:text-teal-100/80 leading-relaxed">
                Anda akan menyelesaikan sesi rapat <strong className="text-slate-900 dark:text-white">{completingTargetMeeting.title}</strong>.
              </p>
              <div className="p-3 bg-amber-50 dark:bg-amber-950/40 rounded-xl border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs text-left leading-relaxed">
                <span className="font-bold block mb-1">Ketentuan Otomatis:</span>
                Seluruh guru dan staf yang berstatus <strong>Belum Hadir</strong> akan otomatis diubah statusnya menjadi <strong>Tidak Hadir (Alpa)</strong> di database presensi.
              </div>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isCompleting}
                onClick={() => setCompletingTargetMeeting(null)}
                className="px-4 py-2 bg-slate-100 dark:bg-[#0b383d] hover:bg-slate-200 dark:hover:bg-[#0f4950] text-slate-700 dark:text-teal-100 rounded-xl text-xs font-semibold transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isCompleting}
                onClick={handleExecuteCompleteMeeting}
                className="px-5 py-2 bg-amber-600 hover:bg-amber-700 dark:bg-amber-600 dark:hover:bg-amber-500 text-white rounded-xl text-xs font-bold transition-colors shadow-sm flex items-center gap-1.5 disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{isCompleting ? 'Memproses...' : 'Ya, Selesaikan & Tandai Tidak Hadir'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL KELOLA DAFTAR KATEGORI RAPAT */}
      {isCategoryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 dark:bg-black/80 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white dark:bg-[#072b2f] rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200 dark:border-[#0f4950] p-6 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-[#0f4950]">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-teal-100 dark:bg-teal-950 text-teal-800 dark:text-teal-300 flex items-center justify-center">
                  <Tag className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Kelola Daftar Kategori Rapat</h3>
                  <p className="text-[11px] text-slate-500 dark:text-teal-200/70">Kategori dapat dipilih saat membuat atau mengedit agenda</p>
                </div>
              </div>
              <button
                onClick={() => setIsCategoryModalOpen(false)}
                className="p-1 text-slate-400 dark:text-teal-400 hover:text-slate-600 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-[#0b383d]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {categoryMsg && (
              <div className="p-2.5 rounded-lg text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>{categoryMsg}</span>
              </div>
            )}

            {/* Form Tambah Kategori Baru */}
            <form onSubmit={handleAddCategorySubmit} className="space-y-2">
              <label className="block text-[11px] font-bold text-slate-700 dark:text-teal-100 uppercase tracking-wide">
                Tambah Kategori Baru
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newCategoryInput}
                  onChange={(e) => setNewCategoryInput(e.target.value)}
                  placeholder="Contoh: Rapat Pleno, Evaluasi Bulanan..."
                  className="flex-1 px-3 py-2 border border-slate-300 dark:border-[#0f4950] rounded-lg text-xs bg-white dark:bg-[#031e21] text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-600 focus:outline-hidden"
                />
                <button
                  type="submit"
                  disabled={!newCategoryInput.trim()}
                  className="px-4 py-2 bg-teal-800 hover:bg-teal-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition-colors shrink-0"
                >
                  Tambah
                </button>
              </div>
            </form>

            {/* List Kategori Saat Ini */}
            <div className="space-y-2 pt-2">
              <div className="flex items-center justify-between">
                <label className="block text-[11px] font-bold text-slate-700 dark:text-teal-100 uppercase tracking-wide">
                  Daftar Kategori Tersedia ({categories.length})
                </label>
                <button
                  type="button"
                  onClick={handleResetCategoriesClick}
                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-700 dark:text-teal-300 dark:hover:text-white flex items-center gap-1 hover:underline cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset Standar</span>
                </button>
              </div>
              <div className="max-h-52 overflow-y-auto space-y-1.5 p-2 bg-slate-50 dark:bg-[#031e21] rounded-xl border border-slate-200 dark:border-[#0f4950]">
                {categories.map((cat) => (
                  <div
                    key={cat}
                    className="flex items-center justify-between p-2.5 bg-white dark:bg-[#072b2f] rounded-lg border border-slate-200 dark:border-[#0f4950] text-xs"
                  >
                    <span className="font-semibold text-slate-800 dark:text-white">{cat}</span>
                    {categories.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCategoryClick(cat)}
                        className="p-1 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                        title="Hapus Kategori"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setIsCategoryModalOpen(false)}
                className="px-4 py-2 bg-teal-900 hover:bg-teal-800 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL KELOLA DAFTAR TEMPAT RAPAT */}
      {isRoomModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 dark:bg-black/80 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white dark:bg-[#072b2f] rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200 dark:border-[#0f4950] p-6 space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-[#0f4950]">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-teal-100 dark:bg-teal-950 text-teal-800 dark:text-teal-300 flex items-center justify-center">
                  <MapPin className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Kelola Daftar Tempat Rapat</h3>
                  <p className="text-[11px] text-slate-500 dark:text-teal-200/70">Daftar lokasi/ruangan dapat dipilih cepat saat membuat agenda</p>
                </div>
              </div>
              <button
                onClick={() => setIsRoomModalOpen(false)}
                className="p-1 text-slate-400 dark:text-teal-400 hover:text-slate-600 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-[#0b383d] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {roomMsg && (
              <div className="p-2.5 rounded-lg text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{roomMsg}</span>
              </div>
            )}

            {/* Form Tambah Tempat Baru */}
            <form onSubmit={handleAddRoomSubmit} className="space-y-2">
              <label className="block text-[11px] font-bold text-slate-700 dark:text-teal-100 uppercase tracking-wide">
                Tambah Tempat / Ruangan Baru
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newRoomInput}
                  onChange={(e) => setNewRoomInput(e.target.value)}
                  placeholder="Contoh: Ruang Multimedia, Gazebo, Gedung Baru..."
                  className="flex-1 px-3 py-2 border border-slate-300 dark:border-[#0f4950] rounded-lg text-xs bg-white dark:bg-[#031e21] text-slate-900 dark:text-white focus:ring-2 focus:ring-teal-600 focus:outline-hidden"
                />
                <button
                  type="submit"
                  disabled={!newRoomInput.trim()}
                  className="px-4 py-2 bg-teal-800 hover:bg-teal-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition-colors shrink-0 cursor-pointer"
                >
                  Tambah
                </button>
              </div>
            </form>

            {/* List Tempat Saat Ini */}
            <div className="space-y-2 pt-2">
              <div className="flex items-center justify-between">
                <label className="block text-[11px] font-bold text-slate-700 dark:text-teal-100 uppercase tracking-wide">
                  Daftar Tempat Tersedia ({rooms.length})
                </label>
                <button
                  type="button"
                  onClick={handleResetRoomsClick}
                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-700 dark:text-teal-300 dark:hover:text-white flex items-center gap-1 hover:underline cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset Standar</span>
                </button>
              </div>
              <div className="max-h-52 overflow-y-auto space-y-1.5 p-2 bg-slate-50 dark:bg-[#031e21] rounded-xl border border-slate-200 dark:border-[#0f4950]">
                {rooms.map((rm) => (
                  <div
                    key={rm}
                    className="flex items-center justify-between p-2.5 bg-white dark:bg-[#072b2f] rounded-lg border border-slate-200 dark:border-[#0f4950] text-xs"
                  >
                    <span className="font-semibold text-slate-800 dark:text-white">{rm}</span>
                    {rooms.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteRoomClick(rm)}
                        className="p-1 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                        title="Hapus Tempat Rapat"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setIsRoomModalOpen(false)}
                className="px-4 py-2 bg-teal-900 hover:bg-teal-800 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL KONFIRMASI HAPUS RAPAT */}
      {deleteTargetMeeting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 dark:bg-black/80 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white dark:bg-[#072b2f] rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-200 dark:border-[#0f4950] p-6 space-y-4">
            <div className="w-12 h-12 rounded-full bg-red-100 dark:bg-red-950/80 text-red-600 dark:text-red-300 flex items-center justify-center mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>

            <div className="text-center space-y-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Konfirmasi Hapus Agenda Rapat
              </h3>
              <p className="text-xs text-slate-600 dark:text-teal-100/80 leading-relaxed">
                Apakah Anda yakin ingin menghapus agenda <strong className="text-slate-900 dark:text-white">{deleteTargetMeeting.title}</strong> ({deleteTargetMeeting.meeting_date})?
              </p>
              <p className="text-[11px] text-red-600 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border dark:border-red-900/60 p-2 rounded-lg font-medium">
                Peringatan: Seluruh riwayat presensi yang telah tercatat untuk rapat ini akan ikut terhapus secara permanen.
              </p>
            </div>

            <div className="pt-2 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteTargetMeeting(null)}
                className="px-4 py-2 bg-slate-100 dark:bg-[#0b383d] hover:bg-slate-200 dark:hover:bg-[#0f4950] text-slate-700 dark:text-teal-100 rounded-xl text-xs font-semibold transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="px-5 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold transition-colors shadow-sm flex items-center gap-1.5 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isDeleting ? 'Menghapus...' : 'Ya, Hapus Agenda Rapat'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
