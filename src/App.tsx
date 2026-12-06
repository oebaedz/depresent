import React, { useEffect, useState, useCallback } from 'react';
import { ActiveTab, Sidebar } from './components/Sidebar';
import { DashboardView } from './components/DashboardView';
import { ScannerView } from './components/ScannerView';
import { ProjectorView } from './components/ProjectorView';
import { MeetingsView } from './components/MeetingsView';
import { TeachersView } from './components/TeachersView';
import { ReportsView } from './components/ReportsView';
import { SchoolProfileView } from './components/SchoolProfileView';
import { MobileCheckinView } from './components/MobileCheckinView';
import { InvitationsView } from './components/InvitationsView';
import { InvitationLettersView } from './components/InvitationLettersView';
import { NotulensiView } from './components/NotulensiView';
import { RsvpConfirmationView } from './components/RsvpConfirmationView';
import { SignatureApprovalView } from './components/SignatureApprovalView';
import { SignatureVerificationView } from './components/SignatureVerificationView';
import { AdminPinModal } from './components/AdminPinModal';
import { SupabaseModal } from './components/SupabaseModal';
import { VercelDeployModal } from './components/VercelDeployModal';
import { WahaModal } from './components/WahaModal';
import { Attendance, Invitation, Meeting, SchoolProfile, Teacher, DocumentType, SignerRole } from './types';
import {
  fetchAttendances,
  fetchInvitations,
  fetchMeetings,
  fetchSchoolProfile,
  fetchSingleMeeting,
  fetchTeachers,
  getCachedAttendances,
  getCachedInvitations,
  getCachedMeetings,
  getCachedProfile,
  getCachedTeachers,
  initLocalStorage,
  updateAdminPinInDb,
} from './lib/storage';
import { getSupabase } from './lib/supabase';
import { fetchMessageTemplatesFromDb } from './lib/waha';
import { runAutoReminderCheck } from './lib/autoReminder';
import { Menu, Database, AlertTriangle, CheckCircle2, Lock, Sun, Moon, BellRing, X, RefreshCw } from 'lucide-react';
import {
  buildRootPublicUrl,
  getRootBaseUrl,
  isPublicRouteActive,
  MEETING_AWARE_TABS,
  navigateToTab,
  parseRouteFromLocation,
  syncDocumentTitle,
  updateMeetingParamInUrl,
} from './lib/router';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    if (typeof window === 'undefined' || isPublicRouteActive()) return 'dashboard';
    return parseRouteFromLocation().tab;
  });
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  // Theme Management (Dark Mode & Dark Teal theme toggle)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('smp_theme');
      if (saved === 'dark' || saved === 'light') return saved;
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return 'light';
  });

  useEffect(() => {
    if (typeof document !== 'undefined') {
      if (theme === 'dark') {
        document.documentElement.classList.add('dark');
        document.documentElement.setAttribute('data-theme', 'dark');
        document.body.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
        document.documentElement.setAttribute('data-theme', 'light');
        document.body.classList.remove('dark');
      }
      localStorage.setItem('smp_theme', theme);
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  // Check if current URL is a teacher RSVP link (e.g. ?rsvp=<meetingId>&t=<teacherId>)
  const [rsvpParams] = useState<{ meetingId: string; teacherId: string } | null>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const meetingId = params.get('rsvp');
      const teacherId = params.get('t') || params.get('teacher');
      if (meetingId && teacherId) {
        return { meetingId, teacherId };
      }
    }
    return null;
  });

  // Check if current URL is a digital signature approval link (e.g. ?sign=<meetingId>&role=<role>&doc=<doc>)
  const [signParams] = useState<{ meetingId: string; role?: SignerRole; doc?: DocumentType } | null>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const meetingId = params.get('sign');
      if (meetingId) {
        return {
          meetingId,
          role: (params.get('role') as SignerRole) || 'secretary',
          doc: (params.get('doc') as DocumentType) || 'attendance_report',
        };
      }
    }
    return null;
  });

  // Check if current URL is a QR code document verification link (e.g. ?verify=<code> or ?code=<code>)
  const [verifyParams] = useState<{ code: string; meetingId?: string } | null>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const code = params.get('verify') || params.get('code') || params.get('cert');
      if (code) {
        return {
          code,
          meetingId: params.get('meeting') || params.get('meetingId') || undefined,
        };
      }
    }
    return null;
  });


  // Check if current URL is a teacher mobile checkin link (e.g. ?checkin=<meetingId>)
  const [mobileCheckinMeetingId] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      return params.get('checkin');
    }
    return null;
  });


  // Local-First Synchronous State Initialization (0ms startup latency)
  const [schoolProfile, setSchoolProfile] = useState<SchoolProfile>(() => getCachedProfile());
  const [teachers, setTeachers] = useState<Teacher[]>(() => getCachedTeachers());
  const [meetings, setMeetings] = useState<Meeting[]>(() => getCachedMeetings());
  const [attendances, setAttendances] = useState<Attendance[]>(() => getCachedAttendances());
  const [invitations, setInvitations] = useState<Invitation[]>(() => getCachedInvitations());

  // Connection & Modals
  const [supabaseStatus, setSupabaseStatus] = useState<'local' | 'tables_missing' | 'connected' | 'demo'>('local');
  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(true);
  const [isRefreshingData, setIsRefreshingData] = useState<boolean>(false);
  const [isSupabaseModalOpen, setIsSupabaseModalOpen] = useState(false);
  const [isVercelModalOpen, setIsVercelModalOpen] = useState(false);
  const [isWahaModalOpen, setIsWahaModalOpen] = useState(false);
  const [autoReminderToast, setAutoReminderToast] = useState<string | null>(null);

  // Admin PIN Protection Gate
  const [adminPin, setAdminPin] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('smp_admin_pin') || '1234';
    }
    return '1234';
  });

  const [isAdminUnlocked, setIsAdminUnlocked] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return sessionStorage.getItem('smp_admin_unlocked') === 'true';
    }
    return false;
  });

  const handleAdminUnlock = () => {
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('smp_admin_unlocked', 'true');
    }
    setIsAdminUnlocked(true);
  };

  const handleAdminLock = () => {
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('smp_admin_unlocked');
    }
    setIsAdminUnlocked(false);
  };

  const handleUpdateAdminPin = async (newPin: string) => {
    setAdminPin(newPin);
    await updateAdminPinInDb(newPin);
  };

  // Selected meeting across views (initialized from ?meeting=<id> URL param if present)
  const [selectedMeetingId, setSelectedMeetingId] = useState<string>(() => {
    if (typeof window !== 'undefined' && !isPublicRouteActive()) {
      const urlMeetingId = parseRouteFromLocation().meetingId;
      if (urlMeetingId) return urlMeetingId;
    }
    const initialMeetings = getCachedMeetings();
    const preferred =
      initialMeetings.find((m) => m.status === 'active') ||
      initialMeetings.find((m) => m.status !== 'upcoming') ||
      initialMeetings[0];
    return preferred?.id || '';
  });

  const handleSelectTab = useCallback(
    (nextTab: ActiveTab) => {
      setActiveTab(nextTab);
      setIsMobileSidebarOpen(false);
      navigateToTab(nextTab, selectedMeetingId);
      syncDocumentTitle(nextTab);
    },
    [selectedMeetingId]
  );

  const handleSelectMeetingId = useCallback(
    (nextMeetingId: string) => {
      setSelectedMeetingId(nextMeetingId);
      updateMeetingParamInUrl(activeTab, nextMeetingId);
    },
    [activeTab]
  );

  // Fast Mobile Meeting Resolver
  const [mobileMeeting, setMobileMeeting] = useState<Meeting | undefined>(() => {
    if (mobileCheckinMeetingId) {
      return getCachedMeetings().find((m) => m.id === mobileCheckinMeetingId);
    }
    return undefined;
  });
  const [isLoadingMobileMeeting, setIsLoadingMobileMeeting] = useState<boolean>(
    Boolean(mobileCheckinMeetingId && !mobileMeeting)
  );

  useEffect(() => {
    if (!mobileCheckinMeetingId) return;

    const existing = meetings.find((m) => m.id === mobileCheckinMeetingId);
    if (existing) {
      setMobileMeeting(existing);
      setIsLoadingMobileMeeting(false);
      return;
    }

    let isMounted = true;
    fetchSingleMeeting(mobileCheckinMeetingId).then((found) => {
      if (isMounted) {
        if (found) {
          setMobileMeeting(found);
        }
        setIsLoadingMobileMeeting(false);
      }
    });

    return () => {
      isMounted = false;
    };
  }, [mobileCheckinMeetingId, meetings]);

  // Fast Background Stale-While-Revalidate without blocking render
  const loadAllData = useCallback(async () => {
    try {
      initLocalStorage();
      const client = getSupabase();

      if (!client) {
        setSupabaseStatus('local');
      } else {
        setSupabaseStatus('connected');
      }

      const [profileData, teacherData, meetingData, attendanceData, invitationData] = await Promise.all([
        fetchSchoolProfile(),
        fetchTeachers(),
        fetchMeetings(),
        fetchAttendances(),
        fetchInvitations(),
        fetchMessageTemplatesFromDb(),
      ]);

      setSchoolProfile(profileData);
      setTeachers(teacherData);
      setMeetings(meetingData);
      setAttendances(attendanceData);
      setInvitations(invitationData);

      if (profileData.admin_pin) {
        setAdminPin(profileData.admin_pin);
        localStorage.setItem('smp_admin_pin', profileData.admin_pin);
      }

      if (meetingData.length > 0) {
        const preferred =
          meetingData.find((m) => m.status === 'active') ||
          meetingData.find((m) => m.status !== 'upcoming') ||
          meetingData[0];

        setSelectedMeetingId((prevId) => {
          if (prevId && meetingData.some((m) => m.id === prevId)) {
            return prevId;
          }
          return preferred.id;
        });
      }
    } catch (err) {
      console.error('Error syncing dePresent data:', err);
    } finally {
      setIsInitialLoading(false);
    }
  }, []);

  const handleGlobalRefresh = useCallback(async () => {
    if (isRefreshingData) return;
    setIsRefreshingData(true);
    try {
      await loadAllData();
    } finally {
      setIsRefreshingData(false);
    }
  }, [isRefreshingData, loadAllData]);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  // Normalize unknown pathnames on initial load, listen to Back/Forward, and sync document title
  useEffect(() => {
    if (typeof window === 'undefined' || isPublicRouteActive()) return;

    const initialParsed = parseRouteFromLocation();
    if (initialParsed.isUnknownPath) {
      navigateToTab('dashboard', selectedMeetingId, { replace: true });
    }
    syncDocumentTitle(initialParsed.tab);

    const handlePopState = () => {
      if (isPublicRouteActive()) return;
      const parsed = parseRouteFromLocation();
      setActiveTab(parsed.tab);
      if (parsed.meetingId) {
        setSelectedMeetingId(parsed.meetingId);
      }
      syncDocumentTitle(parsed.tab);
      if (parsed.isUnknownPath) {
        navigateToTab('dashboard', parsed.meetingId, { replace: true });
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Keep browser title synced and clean stale ?meeting= query after initial data settles
  useEffect(() => {
    if (isPublicRouteActive()) return;
    syncDocumentTitle(activeTab);

    if (!isInitialLoading && meetings.length > 0 && selectedMeetingId && MEETING_AWARE_TABS.has(activeTab)) {
      const exists = meetings.some((m) => m.id === selectedMeetingId);
      if (exists) {
        updateMeetingParamInUrl(activeTab, selectedMeetingId);
      }
    }
  }, [activeTab, selectedMeetingId, isInitialLoading, meetings]);

  // -------------------------------------------------------------------------
  // REAL-TIME SYNC: Otomatis sinkronisasi kehadiran tanpa perlu reload manual
  // -------------------------------------------------------------------------
  useEffect(() => {
    const client = getSupabase();
    if (!client) return;

    // Supabase Postgres Changes Channel
    const channel = client
      .channel('depresent_realtime_channel')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'smp_attendances' },
        async () => {
          const fresh = await fetchAttendances();
          setAttendances(fresh);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'smp_meetings' },
        async () => {
          const fresh = await fetchMeetings();
          setMeetings(fresh);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'smp_school_profile' },
        async () => {
          const fresh = await fetchSchoolProfile();
          setSchoolProfile(fresh);
          if (fresh.admin_pin) {
            setAdminPin(fresh.admin_pin);
            localStorage.setItem('smp_admin_pin', fresh.admin_pin);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'smp_teachers' },
        async () => {
          const fresh = await fetchTeachers();
          setTeachers(fresh);
        }
      )
      .subscribe();

    return () => {
      client.removeChannel(channel);
    };
  }, []);

  // Sinkronisasi logo tab browser dengan logo sekolah yayasan jika ada
  useEffect(() => {
    if (typeof document !== 'undefined' && schoolProfile.logo_url) {
      let link = document.querySelector("link[rel*='icon']") as HTMLLinkElement | null;
      if (link) {
        link.href = schoolProfile.logo_url;
      }
    }
  }, [schoolProfile.logo_url]);

  // Listener event lokal & multi-tab browser
  useEffect(() => {
    const handleLocalAttendance = () => {
      setAttendances(getCachedAttendances());
    };

    const handlePinUpdated = (e: Event) => {
      const custom = e as CustomEvent<string>;
      if (custom.detail) {
        setAdminPin(custom.detail);
      }
    };

    const handleStorageEvent = (e: StorageEvent) => {
      if (e.key === 'smp_attendances_v3') {
        setAttendances(getCachedAttendances());
      } else if (e.key === 'smp_meetings_v3') {
        setMeetings(getCachedMeetings());
      } else if (e.key === 'smp_admin_pin' && e.newValue) {
        setAdminPin(e.newValue);
      } else if (e.key === 'smp_school_profile_v3') {
        setSchoolProfile(getCachedProfile());
      }
    };

    const handleProfileSubUpdated = () => {
      setSchoolProfile(getCachedProfile());
    };

    window.addEventListener('smp_attendance_recorded', handleLocalAttendance);
    window.addEventListener('smp_pin_updated', handlePinUpdated);
    window.addEventListener('smp_waha_groups_updated', handleProfileSubUpdated);
    window.addEventListener('smp_auto_reminder_updated', handleProfileSubUpdated);
    window.addEventListener('storage', handleStorageEvent);

    return () => {
      window.removeEventListener('smp_attendance_recorded', handleLocalAttendance);
      window.removeEventListener('smp_pin_updated', handlePinUpdated);
      window.removeEventListener('smp_waha_groups_updated', handleProfileSubUpdated);
      window.removeEventListener('smp_auto_reminder_updated', handleProfileSubUpdated);
      window.removeEventListener('storage', handleStorageEvent);
    };
  }, []);

  // Auto-Reminder Scheduler (active while admin session is unlocked)
  useEffect(() => {
    if (
      rsvpParams ||
      signParams ||
      verifyParams ||
      mobileCheckinMeetingId ||
      !isAdminUnlocked ||
      isInitialLoading
    ) {
      return;
    }

    const executeCheck = async () => {
      const res = await runAutoReminderCheck({
        meetings,
        teachers,
        attendances,
        invitations,
        schoolProfile,
      });
      if (res.triggeredCount > 0 && res.results.length > 0) {
        setAutoReminderToast(res.results.join(' • '));
        setTimeout(() => setAutoReminderToast(null), 6000);
      }
    };

    const initialTimer = setTimeout(executeCheck, 4000);
    const interval = setInterval(executeCheck, 30000);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, [
    rsvpParams,
    signParams,
    verifyParams,
    mobileCheckinMeetingId,
    isAdminUnlocked,
    isInitialLoading,
    meetings,
    teachers,
    attendances,
    invitations,
    schoolProfile,
  ]);

  const currentMeeting =
    meetings.find((m) => m.id === selectedMeetingId) ||
    meetings.find((m) => m.status === 'active') ||
    meetings.find((m) => m.status !== 'upcoming') ||
    meetings[0];
  const targetCheckinMeeting = mobileMeeting || meetings.find((m) => m.id === mobileCheckinMeetingId);

  // -------------------------------------------------------------------------
  // PUBLIC DOCUMENT & SIGNATURE VERIFICATION MODE (via QR Code Scan)
  // -------------------------------------------------------------------------
  if (verifyParams) {
    return (
      <SignatureVerificationView
        verificationCode={verifyParams.code}
        meetingId={verifyParams.meetingId}
        meetings={meetings}
        teachers={teachers}
        attendances={attendances}
        schoolProfile={schoolProfile}
        onDone={() => {
          if (typeof window !== 'undefined') window.location.href = getRootBaseUrl();
        }}
      />
    );
  }

  // -------------------------------------------------------------------------
  // DIGITAL SIGNATURE APPROVAL MODE (Isolated View for Signers via WhatsApp Link)
  // -------------------------------------------------------------------------
  if (signParams) {
    return (
      <SignatureApprovalView
        meetingId={signParams.meetingId}
        roleParam={signParams.role}
        docParam={signParams.doc}
        meetings={meetings}
        teachers={teachers}
        attendances={attendances}
        invitations={invitations}
        schoolProfile={schoolProfile}
        onRefresh={loadAllData}
      />
    );
  }


  // -------------------------------------------------------------------------
  // RSVP CONFIRMATION MODE (Isolated View for Teachers via WhatsApp Link)
  // -------------------------------------------------------------------------
  if (rsvpParams) {
    return (
      <RsvpConfirmationView
        meetingId={rsvpParams.meetingId}
        teacherId={rsvpParams.teacherId}
        meetings={meetings}
        teachers={teachers}
        schoolProfile={schoolProfile}
        onDone={() => {
          if (typeof window !== 'undefined') window.location.href = getRootBaseUrl();
        }}
      />
    );
  }


  // -------------------------------------------------------------------------
  // MOBILE CHECKIN MODE (Isolated Sandboxed View for Teachers via QR Scan)
  // -------------------------------------------------------------------------
  if (mobileCheckinMeetingId) {
    if (isLoadingMobileMeeting) {
      return (
        <div className="min-h-screen bg-slate-100 flex flex-col items-center justify-center p-6 text-center">
          <div className="bg-white p-7 rounded-2xl border border-slate-200 shadow-md max-w-sm w-full space-y-4">
            <div className="w-12 h-12 rounded-xl bg-teal-800 text-white font-black flex items-center justify-center text-lg mx-auto animate-pulse">
              dP
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-slate-800">Menghubungkan ke Presensi...</h3>
              <p className="text-xs text-slate-500">Memuat data agenda rapat & daftar guru</p>
            </div>
          </div>
        </div>
      );
    }

    return (
      <MobileCheckinView
        meeting={targetCheckinMeeting}
        teachers={teachers}
        schoolProfile={schoolProfile}
        onSuccess={loadAllData}
      />
    );
  }

  // -------------------------------------------------------------------------
  // ADMIN PIN GATE: If not unlocked, display the PIN lock screen
  // -------------------------------------------------------------------------
  if (!isAdminUnlocked) {
    return (
      <AdminPinModal
        schoolProfile={schoolProfile}
        correctPin={adminPin}
        onSuccess={handleAdminUnlock}
        isLoading={isInitialLoading}
      />
    );
  }

  const pageTitles: Record<ActiveTab, { title: string; subtitle: string }> = {
    dashboard: { title: 'Dashboard Presensi', subtitle: 'Pantau kehadiran kegiatan dan statistik real-time' },
    scanner: { title: 'Scan Panitia', subtitle: 'Pindai ID Card fisik guru menggunakan kamera pemindai' },
    projector: { title: 'Layar Proyektor Rapat', subtitle: 'Tampilan layar lebar panggung rapat & presensi mandiri' },
    meetings: { title: 'Agenda Rapat & Kegiatan', subtitle: 'Kelola jadwal rapat kedinasan, pimpinan & notulis' },
    letters: { title: 'Surat Undangan Resmi', subtitle: 'Generate surat dinas ber-kop sekolah, persetujuan QR Kepala Sekolah, PDF & kirim grup' },
    invitations: { title: 'Buku Ekspedisi & RSVP', subtitle: 'Distribusi RSVP WhatsApp WAHA, pantau konfirmasi guru, dan pengesahan buku ekspedisi' },
    teachers: { title: 'Data Guru & ID Card Portrait', subtitle: 'Manajemen PTK ber-NIY dan cetak ID Card format tegak' },
    minutes: { title: 'Notulensi Rapat Kegiatan', subtitle: 'Catat jalannya rapat, butir keputusan, tindak lanjut PIC & foto dokumentasi' },
    reports: { title: 'Laporan Resmi & Berita Acara', subtitle: 'Gabungan Berita Acara Kegiatan, Notulensi, Dokumentasi & Daftar Hadir resmi' },
    profile: { title: 'Profil Yayasan & Sekolah', subtitle: 'Konfigurasi identitas yayasan, sekolah, logo & PIN admin' },
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#031e21] flex text-slate-800 dark:text-teal-50 antialiased selection:bg-teal-700 selection:text-white transition-colors duration-150">
      {/* 1. Left Sidebar Navigation */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={handleSelectTab}
        selectedMeetingId={selectedMeetingId}
        isSupabaseConnected={supabaseStatus === 'connected'}
        supabaseStatus={supabaseStatus}
        isAdminUnlocked={isAdminUnlocked}
        onAdminLock={handleAdminLock}
        onAdminUnlockRequest={() => setIsAdminUnlocked(false)}
        schoolProfile={schoolProfile}
        isOpenMobile={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        onOpenSupabaseModal={() => setIsSupabaseModalOpen(true)}
        onOpenVercelModal={() => setIsVercelModalOpen(true)}
        onOpenWahaModal={() => setIsWahaModalOpen(true)}
      />

      {/* 2. Right Main Viewport Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen overflow-x-hidden">
        {/* Top Contextual Header Bar */}
        <header className="sticky top-0 z-30 bg-white dark:bg-[#072b2f] border-b border-slate-200 dark:border-[#0f4950] h-13 sm:h-15 px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 no-print transition-colors duration-150 shadow-xs">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            {/* Mobile Hamburger Button */}
            <button
              onClick={() => setIsMobileSidebarOpen(true)}
              className="lg:hidden p-2 -ml-1 rounded-lg text-slate-600 dark:text-teal-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#0b383d] cursor-pointer shrink-0"
              title="Buka Menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Breadcrumb / Current View Title */}
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate leading-tight">
                {pageTitles[activeTab].title}
              </h1>
              <p className="hidden sm:block text-[11px] text-slate-500 dark:text-teal-300/80 mt-0.5 truncate">
                {pageTitles[activeTab].subtitle}
              </p>
            </div>
          </div>

          {/* Quick Header Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {schoolProfile.school_name && (
              <span className="hidden md:inline-block text-xs font-semibold text-teal-800 dark:text-teal-200 bg-teal-50 dark:bg-[#0b383d] border border-teal-200 dark:border-teal-700/60 px-2.5 py-1 rounded-md truncate max-w-[200px]">
                {schoolProfile.school_name}
              </span>
            )}

            {/* Global Refresh Data Button (moved from Dashboard for manual Supabase sync across all views) */}
            <button
              onClick={handleGlobalRefresh}
              disabled={isRefreshingData}
              className="inline-flex items-center justify-center gap-1.5 p-2 sm:px-3 sm:py-1.5 text-xs font-semibold text-teal-800 dark:text-teal-100 bg-teal-50 dark:bg-[#0b383d] hover:bg-teal-100 dark:hover:bg-[#0f4950] border border-teal-300 dark:border-teal-700/60 rounded-lg transition-all shadow-xs cursor-pointer whitespace-nowrap disabled:opacity-60"
              title="Segarkan Data Terbaru dari Database Supabase"
              aria-label="Segarkan Data Database"
            >
              <RefreshCw className={`w-4 h-4 text-teal-700 dark:text-teal-300 shrink-0 ${isRefreshingData ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline font-medium">{isRefreshingData ? 'Menyegarkan...' : 'Segarkan'}</span>
            </button>

            {/* Dark Mode Toggle Button (Compact icon-only on mobile) */}
            <button
              onClick={toggleTheme}
              className="inline-flex items-center justify-center gap-1.5 p-2 sm:px-3 sm:py-1.5 text-xs font-semibold text-slate-700 dark:text-teal-100 bg-slate-100 dark:bg-[#0b383d] hover:bg-slate-200 dark:hover:bg-[#0f4950] border border-slate-300 dark:border-teal-700/60 rounded-lg transition-all shadow-xs cursor-pointer whitespace-nowrap"
              title={theme === 'dark' ? 'Beralih ke Mode Terang' : 'Beralih ke Mode Gelap (Dark Teal)'}
              aria-label="Toggle Mode Gelap dan Terang"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="w-4 h-4 text-amber-300 shrink-0" />
                  <span className="hidden sm:inline font-medium">Mode Terang</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-teal-700 shrink-0" />
                  <span className="hidden sm:inline font-medium">Mode Gelap</span>
                </>
              )}
            </button>
          </div>
        </header>

        {/* Database Notice Banner */}
        {supabaseStatus === 'tables_missing' && activeTab !== 'projector' && (
          <aside aria-label="Status database" className="no-print bg-amber-500 text-slate-950 px-3 sm:px-4 py-2 text-[11px] sm:text-xs font-medium border-b border-amber-600">
            <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-slate-950 shrink-0" />
                <span>
                  <strong>Perhatian:</strong> Kredensial Supabase terhubung, namun tabel <code>smp_*</code> belum dibuat di SQL Editor Supabase! Data masih menggunakan penyimpanan lokal browser.
                </span>
              </div>
              <button
                onClick={() => setIsSupabaseModalOpen(true)}
                className="px-3 py-1 bg-slate-950 text-white rounded-md text-xs font-bold hover:bg-slate-800 transition-colors"
              >
                Buka SQL Schema
              </button>
            </div>
          </aside>
        )}

        {/* 3. Dynamic Active View Content Container */}
        <main className="flex-1 p-3 sm:p-5 lg:p-7 max-w-7xl w-full mx-auto">
          {isInitialLoading && getSupabase() ? (
            <div className="space-y-6 animate-pulse">
              <div className="h-16 bg-slate-200 dark:bg-[#072b2f] rounded-2xl border border-slate-300 dark:border-[#0f4950]" />
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {[...Array(6)].map((_, i) => (
                  <div key={i} className="h-24 bg-slate-200 dark:bg-[#072b2f] rounded-xl border border-slate-300 dark:border-[#0f4950]" />
                ))}
              </div>
              <div className="h-96 bg-slate-200 dark:bg-[#072b2f] rounded-2xl border border-slate-300 dark:border-[#0f4950]" />
            </div>
          ) : (
            <div className="transition-all duration-150">
              {activeTab === 'dashboard' && (
              <DashboardView
                meetings={meetings}
                teachers={teachers}
                attendances={attendances}
                invitations={invitations}
                schoolProfile={schoolProfile}
                selectedMeetingId={selectedMeetingId}
                onSelectMeetingId={handleSelectMeetingId}
                onRefresh={loadAllData}
                onNavigateToReports={() => handleSelectTab('reports')}
                onNavigateToScanner={() => handleSelectTab('scanner')}
              />
            )}

            {activeTab === 'scanner' && (
              <ScannerView
                meetings={meetings}
                teachers={teachers}
                selectedMeetingId={selectedMeetingId}
                onSelectMeetingId={handleSelectMeetingId}
                onAttendanceRecorded={loadAllData}
              />
            )}

            {activeTab === 'projector' && (
              <ProjectorView
                meeting={currentMeeting}
                teachers={teachers}
                attendances={attendances}
                schoolProfile={schoolProfile}
                onAttendanceRecorded={loadAllData}
                onOpenMobileCheckin={(meetingId) => {
                  window.open(buildRootPublicUrl(`checkin=${meetingId}`), '_blank');
                }}
              />
            )}

            {activeTab === 'meetings' && (
              <MeetingsView
                meetings={meetings}
                teachers={teachers}
                onRefresh={loadAllData}
                onSelectActiveMeeting={(id) => handleSelectMeetingId(id)}
              />
            )}

            {activeTab === 'letters' && (
              <InvitationLettersView
                meetings={meetings}
                teachers={teachers}
                schoolProfile={schoolProfile}
                selectedMeetingId={selectedMeetingId}
                onSelectMeetingId={handleSelectMeetingId}
                onRefreshMeetings={loadAllData}
              />
            )}

            {activeTab === 'invitations' && (
              <InvitationsView
                meetings={meetings}
                teachers={teachers}
                invitations={invitations}
                selectedMeetingId={selectedMeetingId}
                onSelectMeetingId={handleSelectMeetingId}
                onRefreshInvitations={loadAllData}
                schoolProfile={schoolProfile}
              />
            )}

            {activeTab === 'teachers' && (
              <TeachersView
                teachers={teachers}
                schoolProfile={schoolProfile}
                onRefresh={loadAllData}
              />
            )}

            {activeTab === 'minutes' && (
              <NotulensiView
                meetings={meetings}
                teachers={teachers}
                attendances={attendances}
                schoolProfile={schoolProfile}
                selectedMeetingId={selectedMeetingId}
                onSelectMeetingId={handleSelectMeetingId}
                onNavigateToReports={() => handleSelectTab('reports')}
              />
            )}

            {activeTab === 'reports' && (
              <ReportsView
                meetings={meetings}
                teachers={teachers}
                attendances={attendances}
                schoolProfile={schoolProfile}
                selectedMeetingId={selectedMeetingId}
                onSelectMeetingId={handleSelectMeetingId}
                onNavigateToMinutes={() => handleSelectTab('minutes')}
              />
            )}

            {activeTab === 'profile' && (
              <SchoolProfileView
                profile={schoolProfile}
                onRefresh={loadAllData}
                adminPin={adminPin}
                onUpdateAdminPin={handleUpdateAdminPin}
              />
            )}
          </div>
        )}
      </main>
      </div>

      {/* 4. Global Modals */}
      <SupabaseModal
        isOpen={isSupabaseModalOpen}
        onClose={() => setIsSupabaseModalOpen(false)}
        onConnectionSuccess={loadAllData}
      />

      <VercelDeployModal
        isOpen={isVercelModalOpen}
        onClose={() => setIsVercelModalOpen(false)}
      />

      <WahaModal
        isOpen={isWahaModalOpen}
        onClose={() => setIsWahaModalOpen(false)}
        meetings={meetings}
        teachers={teachers}
        attendances={attendances}
        invitations={invitations}
        schoolProfile={schoolProfile}
      />

      {autoReminderToast && (
        <div className="no-print fixed bottom-4 right-4 z-50 max-w-sm bg-teal-950 text-white border border-emerald-500/40 rounded-xl shadow-2xl p-3 flex items-start gap-2.5 text-xs">
          <BellRing className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <div className="font-bold text-emerald-300">Auto Reminder Terkirim</div>
            <p className="text-teal-100 mt-0.5 leading-snug">{autoReminderToast}</p>
          </div>
          <button
            onClick={() => setAutoReminderToast(null)}
            className="text-teal-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
