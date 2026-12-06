export type ActiveTab =
  | 'dashboard'
  | 'scanner'
  | 'projector'
  | 'meetings'
  | 'letters'
  | 'invitations'
  | 'minutes'
  | 'teachers'
  | 'reports'
  | 'profile';

export const TAB_PATHS: Record<ActiveTab, string> = {
  dashboard: '/',
  scanner: '/scan',
  projector: '/proyektor',
  meetings: '/agenda',
  letters: '/surat-undangan',
  invitations: '/ekspedisi',
  minutes: '/notulensi',
  teachers: '/guru',
  reports: '/laporan',
  profile: '/profil',
};

export const TAB_TITLES: Record<ActiveTab, string> = {
  dashboard: 'Dashboard Presensi',
  scanner: 'Scan Panitia',
  projector: 'Layar Proyektor',
  meetings: 'Agenda Rapat',
  letters: 'Surat Undangan Resmi',
  invitations: 'Buku Ekspedisi & RSVP',
  minutes: 'Notulensi Rapat',
  teachers: 'Data Guru & ID Card',
  reports: 'Laporan Resmi & Berita Acara',
  profile: 'Profil Sekolah',
};

export const MEETING_AWARE_TABS = new Set<ActiveTab>([
  'dashboard',
  'scanner',
  'projector',
  'letters',
  'invitations',
  'minutes',
  'reports',
]);

const PATH_TO_TAB: Record<string, ActiveTab> = {
  '/': 'dashboard',
  '/dashboard': 'dashboard',
  '/scan': 'scanner',
  '/proyektor': 'projector',
  '/agenda': 'meetings',
  '/surat-undangan': 'letters',
  '/ekspedisi': 'invitations',
  '/notulensi': 'minutes',
  '/guru': 'teachers',
  '/laporan': 'reports',
  '/profil': 'profile',
};

export function normalizePathname(pathname: string): string {
  if (!pathname) return '/';
  const trimmed = pathname.trim().toLowerCase();
  if (trimmed === '/') return '/';
  return trimmed.replace(/\/+$/, '') || '/';
}

export function isPublicRouteActive(search?: string): boolean {
  if (typeof window === 'undefined' && search === undefined) return false;
  const rawSearch = search !== undefined ? search : window.location.search;
  const params = new URLSearchParams(rawSearch);

  const isRsvp = Boolean(params.get('rsvp') && (params.get('t') || params.get('teacher')));
  const isSign = Boolean(params.get('sign'));
  const isVerify = Boolean(params.get('verify') || params.get('code') || params.get('cert'));
  const isCheckin = Boolean(params.get('checkin'));

  return isRsvp || isSign || isVerify || isCheckin;
}

export interface ParsedRoute {
  tab: ActiveTab;
  meetingId: string | null;
  isUnknownPath: boolean;
}

export function parseRouteFromLocation(
  pathname?: string,
  search?: string
): ParsedRoute {
  const rawPath =
    pathname !== undefined
      ? pathname
      : typeof window !== 'undefined'
      ? window.location.pathname
      : '/';
  const rawSearch =
    search !== undefined
      ? search
      : typeof window !== 'undefined'
      ? window.location.search
      : '';

  const normalized = normalizePathname(rawPath);
  const matchedTab = PATH_TO_TAB[normalized];
  const params = new URLSearchParams(rawSearch);
  const rawMeeting = params.get('meeting')?.trim() || null;

  return {
    tab: matchedTab || 'dashboard',
    meetingId: rawMeeting,
    isUnknownPath: !matchedTab,
  };
}

export function buildTabUrl(
  tab: ActiveTab,
  meetingId?: string | null,
  preserveSearch?: string
): string {
  const path = TAB_PATHS[tab] || '/';
  const rawSearch =
    preserveSearch !== undefined
      ? preserveSearch
      : typeof window !== 'undefined'
      ? window.location.search
      : '';
  const params = new URLSearchParams(rawSearch);

  params.delete('meeting');
  if (meetingId && MEETING_AWARE_TABS.has(tab)) {
    params.set('meeting', meetingId);
  }

  const queryString = params.toString();
  return queryString ? `${path}?${queryString}` : path;
}

export function navigateToTab(
  tab: ActiveTab,
  meetingId?: string | null,
  options?: { replace?: boolean }
): void {
  if (typeof window === 'undefined' || isPublicRouteActive()) return;

  const targetUrl = buildTabUrl(tab, meetingId);
  const currentUrl = `${window.location.pathname}${window.location.search}`;
  if (targetUrl === currentUrl) return;

  if (options?.replace) {
    window.history.replaceState({ tab, meetingId: meetingId || null }, '', targetUrl);
  } else {
    window.history.pushState({ tab, meetingId: meetingId || null }, '', targetUrl);
  }
}

export function updateMeetingParamInUrl(
  tab: ActiveTab,
  meetingId: string | null
): void {
  if (typeof window === 'undefined' || isPublicRouteActive()) return;

  const targetUrl = buildTabUrl(tab, meetingId);
  const currentUrl = `${window.location.pathname}${window.location.search}`;
  if (targetUrl === currentUrl) return;

  window.history.replaceState({ tab, meetingId: meetingId || null }, '', targetUrl);
}

export function getRootBaseUrl(): string {
  if (typeof window === 'undefined') return '/';
  return `${window.location.origin}/`;
}

export function buildRootPublicUrl(queryString: string): string {
  const cleanQuery = queryString.startsWith('?') ? queryString.slice(1) : queryString;
  const base = getRootBaseUrl();
  return cleanQuery ? `${base}?${cleanQuery}` : base;
}

export function syncDocumentTitle(tab: ActiveTab): void {
  if (typeof document === 'undefined' || isPublicRouteActive()) return;
  const label = TAB_TITLES[tab] || 'dePresent';
  document.title = `${label} · dePresent`;
}
