import React, { useEffect, useMemo, useRef, useState } from 'react';
import { jsPDF } from 'jspdf';
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  CornerDownRight,
  Download,
  FileText,
  Image as ImageIcon,
  ListChecks,
  NotebookPen,
  Plus,
  Printer,
  Send,
  Table2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ActionItem,
  ActionItemStatus,
  Attendance,
  DiscussionItem,
  DiscussionSubNode,
  DiscussionTable,
  DocumentSignature,
  DocumentationPhoto,
  Meeting,
  MeetingMinutes,
  SchoolProfile,
  Teacher,
  WahaGroup,
} from '../types';
import {
  ensureMeetingSignatures,
  getCachedDocumentSignatures,
  getWahaGroups,
  sortMeetingsClosestFirst,
} from '../lib/storage';
import {
  buildMinutesWhatsAppSummary,
  compressDocumentationImage,
  fetchMeetingMinutesFromDb,
  getActionItemStatusLabel,
  getCachedMeetingMinutes,
  MeetingAttendanceSummary,
  saveMeetingMinutes,
} from '../lib/meetingMinutes';
import { formatIndonesianDateLong, formatIndonesianDay } from '../lib/invitationLetter';
import { appendElementToPdf, captureElementAsPng } from '../lib/infographicExport';
import { invokeWahaNotification } from '../lib/waha';
import { generateUUID } from '../lib/uuid';
import { DigitalSignatureBadge } from './DigitalSignatureBadge';
import { DiscussionOutlinePrint } from './DiscussionOutlineRenderer';

interface DiscussionTableEditorProps {
  table: DiscussionTable;
  onChange: (nextTable: DiscussionTable) => void;
  onRemove: () => void;
}

const DiscussionTableEditor: React.FC<DiscussionTableEditorProps> = ({
  table,
  onChange,
  onRemove,
}) => {
  const handleAddColumn = () => {
    const nextColIndex = table.headers.length + 1;
    onChange({
      ...table,
      headers: [...table.headers, `Kolom ${nextColIndex}`],
      rows: table.rows.map((r) => [...r, '']),
    });
  };

  const handleRemoveLastColumn = () => {
    if (table.headers.length <= 1) return;
    onChange({
      ...table,
      headers: table.headers.slice(0, -1),
      rows: table.rows.map((r) => r.slice(0, -1)),
    });
  };

  const handleAddRow = () => {
    onChange({
      ...table,
      rows: [...table.rows, table.headers.map(() => '')],
    });
  };

  const handleRemoveRow = (rowIdx: number) => {
    if (table.rows.length <= 1) return;
    onChange({
      ...table,
      rows: table.rows.filter((_, idx) => idx !== rowIdx),
    });
  };

  return (
    <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#031e21] border border-slate-200 dark:border-[#0f4950] space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-1 min-w-[180px]">
          <Table2 className="w-3.5 h-3.5 text-teal-700 dark:text-teal-300 shrink-0" />
          <input
            type="text"
            value={table.title || ''}
            onChange={(e) => onChange({ ...table, title: e.target.value })}
            placeholder="Judul tabel sisipan (opsional, misal: Pembagian Tugas)"
            className="w-full bg-white dark:bg-[#072b2f] border border-slate-300 dark:border-[#0f4950] rounded-md px-2.5 py-1 text-xs font-semibold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-teal-500"
          />
        </div>
        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
          <button
            type="button"
            onClick={handleAddRow}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white dark:bg-[#072b2f] hover:bg-slate-100 dark:hover:bg-[#0b383d] border border-slate-300 dark:border-[#0f4950] text-[11px] font-semibold text-slate-700 dark:text-teal-100 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            <span>Baris</span>
          </button>
          <button
            type="button"
            onClick={handleAddColumn}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white dark:bg-[#072b2f] hover:bg-slate-100 dark:hover:bg-[#0b383d] border border-slate-300 dark:border-[#0f4950] text-[11px] font-semibold text-slate-700 dark:text-teal-100 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            <span>Kolom</span>
          </button>
          {table.headers.length > 1 && (
            <button
              type="button"
              onClick={handleRemoveLastColumn}
              className="px-2 py-1 rounded-md bg-white dark:bg-[#072b2f] hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-slate-300 dark:border-[#0f4950] text-[11px] font-medium text-rose-600 dark:text-rose-400 whitespace-nowrap cursor-pointer"
              title="Hapus kolom terakhir"
            >
              - Kolom
            </button>
          )}
          <button
            type="button"
            onClick={onRemove}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
            title="Hapus tabel"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="overflow-x-auto border border-slate-300 dark:border-[#0f4950] rounded-md bg-white dark:bg-[#072b2f]">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="bg-slate-100 dark:bg-[#031e21] border-b border-slate-300 dark:border-[#0f4950]">
              {table.headers.map((header, hIdx) => (
                <th key={hIdx} className="p-1.5 border-r last:border-r-0 border-slate-300 dark:border-[#0f4950] min-w-[120px]">
                  <input
                    type="text"
                    value={header}
                    onChange={(e) => {
                      const nextHeaders = table.headers.map((h, i) => (i === hIdx ? e.target.value : h));
                      onChange({ ...table, headers: nextHeaders });
                    }}
                    placeholder={`Judul Kolom ${hIdx + 1}`}
                    className="w-full bg-white dark:bg-[#072b2f] border border-slate-200 dark:border-[#0f4950] rounded px-2 py-1 text-[11px] font-bold text-slate-900 dark:text-white focus:outline-hidden focus:ring-1 focus:ring-teal-500"
                  />
                </th>
              ))}
              <th className="w-9 p-1 text-center text-[10px] font-semibold text-slate-500 dark:text-teal-300">
                Aksi
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-[#0f4950]">
            {table.rows.map((row, rIdx) => (
              <tr key={rIdx}>
                {table.headers.map((_, cIdx) => (
                  <td key={cIdx} className="p-1.5 border-r border-slate-200 dark:border-[#0f4950]">
                    <input
                      type="text"
                      value={row[cIdx] ?? ''}
                      onChange={(e) => {
                        const nextRows = table.rows.map((r, ri) =>
                          ri === rIdx
                            ? table.headers.map((__, ci) => (ci === cIdx ? e.target.value : r[ci] ?? ''))
                            : r
                        );
                        onChange({ ...table, rows: nextRows });
                      }}
                      placeholder="..."
                      className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-200 dark:border-[#0f4950] rounded px-2 py-1 text-xs text-slate-900 dark:text-teal-50 focus:outline-hidden focus:ring-1 focus:ring-teal-500"
                    />
                  </td>
                ))}
                <td className="p-1 text-center">
                  <button
                    type="button"
                    disabled={table.rows.length <= 1}
                    onClick={() => handleRemoveRow(rIdx)}
                    className="p-1 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                    title="Hapus baris"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

interface DiscussionNodeEditorProps {
  node: DiscussionSubNode;
  numberLabel: string;
  depth: number;
  onChange: (nextNode: DiscussionSubNode) => void;
  onRemove: () => void;
}

const DiscussionNodeEditor: React.FC<DiscussionNodeEditorProps> = ({
  node,
  numberLabel,
  depth,
  onChange,
  onRemove,
}) => {
  const createDefaultTable = (): DiscussionTable => ({
    id: generateUUID(),
    title: '',
    headers: ['Aspek / Poin', 'Keterangan / Target'],
    rows: [
      ['', ''],
      ['', ''],
    ],
  });

  const handleAddChild = () => {
    const newChild: DiscussionSubNode = {
      id: generateUUID(),
      title: '',
      notes: '',
      tables: [],
      children: [],
    };
    onChange({
      ...node,
      children: [...(node.children || []), newChild],
    });
  };

  const handleAddTable = () => {
    onChange({
      ...node,
      tables: [...(node.tables || []), createDefaultTable()],
    });
  };

  return (
    <div className="pl-3.5 border-l border-slate-300 dark:border-[#0f4950] space-y-2.5 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-bold font-mono tabular-nums text-teal-700 dark:text-teal-300">
          <CornerDownRight className="w-3.5 h-3.5 shrink-0 opacity-75" />
          <span>Sub-Topik {numberLabel}</span>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {depth < 4 && (
            <button
              type="button"
              onClick={handleAddChild}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 dark:bg-[#031e21] hover:bg-slate-200 dark:hover:bg-[#0b383d] border border-slate-300 dark:border-[#0f4950] text-[11px] font-semibold text-slate-800 dark:text-teal-100 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>Sub-Topik</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleAddTable}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 dark:bg-[#031e21] hover:bg-slate-200 dark:hover:bg-[#0b383d] border border-slate-300 dark:border-[#0f4950] text-[11px] font-semibold text-slate-800 dark:text-teal-100 whitespace-nowrap cursor-pointer"
          >
            <Table2 className="w-3 h-3" />
            <span>Tabel</span>
          </button>
          <button
            type="button"
            onClick={onRemove}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
            title="Hapus sub-topik"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="space-y-2">
        <input
          type="text"
          value={node.title}
          onChange={(e) => onChange({ ...node, title: e.target.value })}
          placeholder={`Judul sub-topik ${numberLabel}...`}
          className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-teal-500"
        />
        <textarea
          rows={2}
          value={node.notes || ''}
          onChange={(e) => onChange({ ...node, notes: e.target.value })}
          placeholder={`Uraian / catatan sub-topik ${numberLabel} (opsional)...`}
          className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-teal-500 leading-relaxed"
        />
      </div>

      {node.tables && node.tables.length > 0 && (
        <div className="space-y-2">
          {node.tables.map((tbl) => (
            <DiscussionTableEditor
              key={tbl.id}
              table={tbl}
              onChange={(nextTbl) =>
                onChange({
                  ...node,
                  tables: (node.tables || []).map((t) => (t.id === tbl.id ? nextTbl : t)),
                })
              }
              onRemove={() =>
                onChange({
                  ...node,
                  tables: (node.tables || []).filter((t) => t.id !== tbl.id),
                })
              }
            />
          ))}
        </div>
      )}

      {node.children && node.children.length > 0 && (
        <div className="space-y-2.5 pt-1">
          {node.children.map((child, cIdx) => (
            <DiscussionNodeEditor
              key={child.id}
              node={child}
              numberLabel={`${numberLabel}.${cIdx + 1}`}
              depth={depth + 1}
              onChange={(nextChild) =>
                onChange({
                  ...node,
                  children: (node.children || []).map((c) => (c.id === child.id ? nextChild : c)),
                })
              }
              onRemove={() =>
                onChange({
                  ...node,
                  children: (node.children || []).filter((c) => c.id !== child.id),
                })
              }
            />
          ))}
        </div>
      )}
    </div>
  );
};

interface NotulensiViewProps {
  meetings: Meeting[];
  teachers: Teacher[];
  attendances: Attendance[];
  schoolProfile: SchoolProfile;
  selectedMeetingId?: string;
  onSelectMeetingId?: (id: string) => void;
  onNavigateToReports?: () => void;
}

const MAX_PHOTOS = 6;

export const NotulensiView: React.FC<NotulensiViewProps> = ({
  meetings,
  teachers,
  attendances,
  schoolProfile,
  selectedMeetingId: propSelectedMeetingId,
  onSelectMeetingId,
  onNavigateToReports,
}) => {
  const sortedMeetingsList = useMemo(() => sortMeetingsClosestFirst(meetings), [meetings]);
  const defaultMeeting =
    meetings.find((m) => m.status === 'active') ||
    meetings.find((m) => m.status !== 'upcoming') ||
    sortedMeetingsList[0] ||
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

  const currentMeeting =
    meetings.find((m) => m.id === selectedMeetingId) || defaultMeeting;
  const isUpcoming = currentMeeting?.status === 'upcoming';

  // Active invited teachers & attendance stats
  const isCustomMeeting =
    currentMeeting &&
    currentMeeting.target_type === 'custom' &&
    Array.isArray(currentMeeting.invited_teacher_ids) &&
    currentMeeting.invited_teacher_ids.length > 0;

  const meetingTeachers = useMemo(
    () =>
      teachers
        .filter((t) => t.is_active)
        .filter((t) => !isCustomMeeting || currentMeeting?.invited_teacher_ids?.includes(t.id)),
    [teachers, isCustomMeeting, currentMeeting]
  );

  const allActiveTeachers = useMemo(
    () => teachers.filter((t) => t.is_active).sort((a, b) => a.name.localeCompare(b.name)),
    [teachers]
  );

  const stats: MeetingAttendanceSummary = useMemo(() => {
    if (!currentMeeting) {
      return { total: 0, hadir: 0, terlambat: 0, izin: 0, sakit: 0, tidakHadir: 0, rate: 0 };
    }
    const list = attendances.filter((a) => a.meeting_id === currentMeeting.id);
    const total = meetingTeachers.length;
    const hadir = list.filter((a) => a.status === 'hadir').length;
    const terlambat = list.filter((a) => a.status === 'terlambat').length;
    const izin = list.filter((a) => a.status === 'izin').length;
    const sakit = list.filter((a) => a.status === 'sakit').length;
    const tidakHadir = Math.max(0, total - (hadir + terlambat + izin + sakit));
    const rate = total > 0 ? Math.round(((hadir + terlambat) / total) * 100) : 0;
    return { total, hadir, terlambat, izin, sakit, tidakHadir, rate };
  }, [currentMeeting, attendances, meetingTeachers]);

  // Minutes state + debounced auto-save
  const [minutes, setMinutes] = useState<MeetingMinutes>(() =>
    getCachedMeetingMinutes(currentMeeting)
  );
  const [saveState, setSaveState] = useState<'saved' | 'saving'>('saved');
  const hasHydratedRef = useRef(false);

  useEffect(() => {
    if (!currentMeeting) return;
    let isMounted = true;
    hasHydratedRef.current = false;
    setMinutes(getCachedMeetingMinutes(currentMeeting));

    fetchMeetingMinutesFromDb(currentMeeting)
      .then((loaded) => {
        if (isMounted) {
          setMinutes(loaded);
          setTimeout(() => {
            if (isMounted) hasHydratedRef.current = true;
          }, 50);
        }
      })
      .catch(() => {
        if (isMounted) hasHydratedRef.current = true;
      });

    return () => {
      isMounted = false;
    };
  }, [currentMeeting?.id]);

  useEffect(() => {
    if (!currentMeeting || !minutes.meeting_id || !hasHydratedRef.current) return;
    setSaveState('saving');
    const timer = setTimeout(() => {
      saveMeetingMinutes(minutes)
        .then(() => setSaveState('saved'))
        .catch(() => setSaveState('saved'));
    }, 600);
    return () => clearTimeout(timer);
  }, [minutes, currentMeeting?.id]);

  // Signatures (synced with 3-step attendance_report signatures)
  const [signatures, setSignatures] = useState<DocumentSignature[]>(() =>
    currentMeeting ? getCachedDocumentSignatures(currentMeeting.id) : []
  );

  useEffect(() => {
    if (!currentMeeting) return;
    let mounted = true;
    ensureMeetingSignatures(currentMeeting, schoolProfile, meetingTeachers)
      .then((sigs) => {
        if (mounted) setSignatures(sigs);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [currentMeeting?.id, schoolProfile.headmaster_name]);

  const secretarySig = signatures.find(
    (s) => s.document_type === 'attendance_report' && s.signer_role === 'secretary'
  );
  const leaderSig = signatures.find(
    (s) => s.document_type === 'attendance_report' && s.signer_role === 'leader'
  );
  const headmasterSig = signatures.find(
    (s) => s.document_type === 'attendance_report' && s.signer_role === 'headmaster'
  );

  // Toast & async action states
  const [toast, setToast] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(
    null
  );
  const showToast = (text: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToast({ text, type });
    setTimeout(() => setToast(null), 4000);
  };

  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isCompressingPhotos, setIsCompressingPhotos] = useState(false);

  // WAHA Send Modal State
  const [isWahaSendOpen, setIsWahaSendOpen] = useState(false);
  const [wahaGroups, setWahaGroups] = useState<WahaGroup[]>(() => getWahaGroups(schoolProfile));
  const [selectedGroupId, setSelectedGroupId] = useState<string>(() => {
    const groups = getWahaGroups(schoolProfile);
    return groups.find((g) => g.is_default)?.group_id || groups[0]?.group_id || schoolProfile.waha_group_id || '';
  });
  const [wahaSendMode, setWahaSendMode] = useState<'summary_only' | 'summary_with_image'>(
    'summary_with_image'
  );
  const [wahaMessageDraft, setWahaMessageDraft] = useState('');
  const [isSendingWaha, setIsSendingWaha] = useState(false);

  useEffect(() => {
    const groups = getWahaGroups(schoolProfile);
    setWahaGroups(groups);
    if (!selectedGroupId && groups.length > 0) {
      setSelectedGroupId(groups.find((g) => g.is_default)?.group_id || groups[0].group_id);
    }
  }, [schoolProfile, selectedGroupId]);

  const page1ExportRef = useRef<HTMLDivElement>(null);
  const page2ExportRef = useRef<HTMLDivElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  // Discussion handlers (topik, sub-topik rekursif, & tabel sisipan)
  const handleAddDiscussion = () => {
    const newItem: DiscussionItem = {
      id: generateUUID(),
      topic: '',
      presenter: currentMeeting?.leader_name || '',
      summary: '',
      tables: [],
      sub_items: [],
    };
    setMinutes((prev) => ({
      ...prev,
      discussion_items: [...prev.discussion_items, newItem],
    }));
  };

  const handleUpdateDiscussion = (
    id: string,
    field: 'topic' | 'presenter' | 'summary',
    value: string
  ) => {
    setMinutes((prev) => ({
      ...prev,
      discussion_items: prev.discussion_items.map((item) =>
        item.id === id ? { ...item, [field]: value } : item
      ),
    }));
  };

  const handleAddTopicSubItem = (topicId: string) => {
    const newNode: DiscussionSubNode = {
      id: generateUUID(),
      title: '',
      notes: '',
      tables: [],
      children: [],
    };
    setMinutes((prev) => ({
      ...prev,
      discussion_items: prev.discussion_items.map((item) =>
        item.id === topicId
          ? { ...item, sub_items: [...(item.sub_items || []), newNode] }
          : item
      ),
    }));
  };

  const handleUpdateTopicSubItems = (topicId: string, subItems: DiscussionSubNode[]) => {
    setMinutes((prev) => ({
      ...prev,
      discussion_items: prev.discussion_items.map((item) =>
        item.id === topicId ? { ...item, sub_items: subItems } : item
      ),
    }));
  };

  const handleAddTopicTable = (topicId: string) => {
    const newTable: DiscussionTable = {
      id: generateUUID(),
      title: '',
      headers: ['Aspek / Poin', 'Keterangan / Target'],
      rows: [
        ['', ''],
        ['', ''],
      ],
    };
    setMinutes((prev) => ({
      ...prev,
      discussion_items: prev.discussion_items.map((item) =>
        item.id === topicId
          ? { ...item, tables: [...(item.tables || []), newTable] }
          : item
      ),
    }));
  };

  const handleUpdateTopicTables = (topicId: string, tables: DiscussionTable[]) => {
    setMinutes((prev) => ({
      ...prev,
      discussion_items: prev.discussion_items.map((item) =>
        item.id === topicId ? { ...item, tables } : item
      ),
    }));
  };

  const handleRemoveDiscussion = (id: string) => {
    setMinutes((prev) => ({
      ...prev,
      discussion_items: prev.discussion_items.filter((item) => item.id !== id),
    }));
  };

  // Decisions handlers
  const handleAddDecision = () => {
    setMinutes((prev) => ({
      ...prev,
      decisions: [...prev.decisions, ''],
    }));
  };

  const handleUpdateDecision = (index: number, value: string) => {
    setMinutes((prev) => ({
      ...prev,
      decisions: prev.decisions.map((d, i) => (i === index ? value : d)),
    }));
  };

  const handleRemoveDecision = (index: number) => {
    setMinutes((prev) => ({
      ...prev,
      decisions: prev.decisions.filter((_, i) => i !== index),
    }));
  };

  // Action items handlers
  const handleAddActionItem = () => {
    const defaultDate = currentMeeting?.meeting_date || new Date().toISOString().split('T')[0];
    const newAction: ActionItem = {
      id: generateUUID(),
      task: '',
      pic_teacher_id: '',
      pic_name: '',
      due_date: defaultDate,
      status: 'pending',
    };
    setMinutes((prev) => ({
      ...prev,
      action_items: [...prev.action_items, newAction],
    }));
  };

  const handleUpdateActionItem = (id: string, patch: Partial<ActionItem>) => {
    setMinutes((prev) => ({
      ...prev,
      action_items: prev.action_items.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    }));
  };

  const handleSelectActionPic = (id: string, teacherId: string) => {
    if (!teacherId) {
      handleUpdateActionItem(id, { pic_teacher_id: '', pic_name: '' });
      return;
    }
    const found = allActiveTeachers.find((t) => t.id === teacherId);
    handleUpdateActionItem(id, {
      pic_teacher_id: teacherId,
      pic_name: found?.name || '',
    });
  };

  const handleRemoveActionItem = (id: string) => {
    setMinutes((prev) => ({
      ...prev,
      action_items: prev.action_items.filter((item) => item.id !== id),
    }));
  };

  // Photo documentation upload & compression
  const handlePhotoFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remainingSlots = Math.max(0, MAX_PHOTOS - minutes.documentation_photos.length);
    if (remainingSlots === 0) {
      showToast(`Maksimal ${MAX_PHOTOS} foto dokumentasi per kegiatan.`, 'info');
      return;
    }

    const filesToProcess = files.slice(0, remainingSlots);
    setIsCompressingPhotos(true);
    try {
      const compressedList: DocumentationPhoto[] = [];
      for (const file of filesToProcess) {
        if (!file.type.startsWith('image/')) continue;
        const dataUrl = await compressDocumentationImage(file);
        const cleanCaption = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
        compressedList.push({
          id: generateUUID(),
          data_url: dataUrl,
          caption: cleanCaption || 'Dokumentasi kegiatan rapat',
          uploaded_at: new Date().toISOString(),
        });
      }

      if (compressedList.length > 0) {
        setMinutes((prev) => ({
          ...prev,
          documentation_photos: [...prev.documentation_photos, ...compressedList],
        }));
        showToast(`${compressedList.length} foto dokumentasi berhasil dikompresi & ditambahkan.`);
      }
    } catch (err) {
      console.error('Failed compressing documentation photo:', err);
      showToast('Gagal memproses foto dokumentasi. Pastikan format gambar didukung.', 'error');
    } finally {
      setIsCompressingPhotos(false);
    }
  };

  const handleUpdatePhotoCaption = (id: string, caption: string) => {
    setMinutes((prev) => ({
      ...prev,
      documentation_photos: prev.documentation_photos.map((p) =>
        p.id === id ? { ...p, caption } : p
      ),
    }));
  };

  const handleRemovePhoto = (id: string) => {
    setMinutes((prev) => ({
      ...prev,
      documentation_photos: prev.documentation_photos.filter((p) => p.id !== id),
    }));
  };

  // Print Handler with System Footer (Clean light margins regardless of dark theme)
  const handlePrintMinutes = () => {
    if (!currentMeeting || isUpcoming) return;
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

  // Export compressed PDF with automatic multi-page pagination
  const handleDownloadMinutesPdf = async () => {
    if (!currentMeeting || isUpcoming || !page1ExportRef.current) return;
    setIsExportingPdf(true);
    try {
      await saveMeetingMinutes(minutes);

      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
        compress: true,
      });

      await appendElementToPdf(pdf, page1ExportRef.current, {
        pixelRatio: 1.7,
        quality: 0.88,
        addPageBefore: false,
      });

      if (minutes.documentation_photos.length > 0 && page2ExportRef.current) {
        await appendElementToPdf(pdf, page2ExportRef.current, {
          pixelRatio: 1.7,
          quality: 0.86,
          addPageBefore: true,
        });
      }

      const cleanTitle = currentMeeting.title.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
      pdf.save(`Notulensi_${cleanTitle || 'Rapat'}_${currentMeeting.meeting_date}.pdf`);
      showToast('PDF Notulensi Rapat berhasil diunduh.');
    } catch (err) {
      console.error('Failed to export minutes PDF:', err);
      showToast('Gagal mengekspor PDF Notulensi.', 'error');
    } finally {
      setIsExportingPdf(false);
    }
  };

  // Open WAHA modal
  const handleOpenWahaModal = () => {
    if (!currentMeeting || isUpcoming) return;
    setWahaMessageDraft(
      buildMinutesWhatsAppSummary({
        meeting: currentMeeting,
        minutes,
        stats,
        profile: schoolProfile,
      })
    );
    setIsWahaSendOpen(true);
  };

  const handleSendMinutesToWaha = async () => {
    if (!currentMeeting || isUpcoming) return;
    const target = selectedGroupId.trim();
    if (!target) {
      showToast('Pilih atau isi ID Grup WhatsApp tujuan terlebih dahulu.', 'error');
      return;
    }

    setIsSendingWaha(true);
    try {
      await saveMeetingMinutes(minutes);

      if (wahaSendMode === 'summary_with_image' && page1ExportRef.current) {
        const page1Png = await captureElementAsPng(page1ExportRef.current);
        const res1 = await invokeWahaNotification({
          action: 'group_recap',
          recipient: target,
          message: wahaMessageDraft,
          image: page1Png.dataUrl,
          filename: `notulensi-${currentMeeting.id.slice(0, 6)}.png`,
          metadata: {
            meetingId: currentMeeting.id,
            type: 'meeting_minutes_summary',
            page: 1,
          },
        });

        if (!res1.success) {
          showToast(`Gagal mengirim notulensi ke WAHA: ${res1.message}`, 'error');
          return;
        }

        if (minutes.documentation_photos.length > 0 && page2ExportRef.current) {
          await new Promise((r) => setTimeout(r, 500));
          const page2Png = await captureElementAsPng(page2ExportRef.current);
          await invokeWahaNotification({
            action: 'group_recap',
            recipient: target,
            message: `📸 *Lampiran Dokumentasi Kegiatan*\nAgenda: *${currentMeeting.title}*`,
            image: page2Png.dataUrl,
            filename: `dokumentasi-${currentMeeting.id.slice(0, 6)}.png`,
            metadata: {
              meetingId: currentMeeting.id,
              type: 'meeting_minutes_photos',
              page: 2,
            },
          });
        }

        showToast(`Ringkasan & lembar Notulensi berhasil dikirim ke grup WhatsApp!`);
      } else {
        const res = await invokeWahaNotification({
          action: 'group_recap',
          recipient: target,
          message: wahaMessageDraft,
          metadata: {
            meetingId: currentMeeting.id,
            type: 'meeting_minutes_text',
          },
        });
        if (!res.success) {
          showToast(`Gagal mengirim ringkasan ke WAHA: ${res.message}`, 'error');
          return;
        }
        showToast('Ringkasan teks Notulensi berhasil dikirim ke grup WhatsApp!');
      }

      setIsWahaSendOpen(false);
    } catch (err) {
      console.error('WAHA minutes send error:', err);
      showToast('Terjadi kesalahan saat mengirim notulensi ke WAHA.', 'error');
    } finally {
      setIsSendingWaha(false);
    }
  };

  if (!currentMeeting) {
    return (
      <div className="bg-white dark:bg-[#072b2f] border border-slate-200 dark:border-[#0f4950] rounded-xl p-8 text-center space-y-2">
        <NotebookPen className="w-8 h-8 text-teal-600 dark:text-teal-400 mx-auto" />
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Belum Ada Agenda Rapat
        </h3>
        <p className="text-xs text-slate-500 dark:text-teal-200/80">
          Buat agenda rapat di menu Agenda Rapat terlebih dahulu untuk menyusun notulensi kegiatan.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-4 right-4 left-4 sm:left-auto z-50 px-4 py-2.5 rounded-xl shadow-xl flex items-center gap-2.5 border text-xs sm:text-sm font-medium ${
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

      {/* Interactive Editor Area (Hidden on Browser Print) */}
      <div className="space-y-4 no-print">
      {/* Top Toolbar & Meeting Selector */}
      <div className="bg-white dark:bg-[#072b2f] border border-slate-200 dark:border-[#0f4950] rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex-1 min-w-0 space-y-1">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-teal-200">
              Agenda Rapat
            </label>
            <select
              value={currentMeeting.id}
              onChange={(e) => handleChangeMeeting(e.target.value)}
              className="w-full lg:max-w-md bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-teal-500"
            >
              {sortedMeetingsList.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.status === 'active' ? '[Aktif] ' : m.status === 'upcoming' ? '[Upcoming] ' : ''}
                  {m.meeting_date} · {m.title}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <span className="text-[11px] text-slate-500 dark:text-teal-300/80 mr-1 whitespace-nowrap">
              {saveState === 'saving' ? 'Menyimpan...' : 'Tersimpan otomatis'}
            </span>

            <button
              type="button"
              disabled={isUpcoming || isExportingPdf}
              onClick={handleDownloadMinutesPdf}
              title={isUpcoming ? 'Rapat belum dimulai (Upcoming)' : 'Unduh PDF Notulensi Rapat'}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white dark:bg-[#031e21] hover:bg-slate-50 dark:hover:bg-[#0b383d] disabled:opacity-50 disabled:cursor-not-allowed text-slate-800 dark:text-teal-100 border border-slate-300 dark:border-[#0f4950] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              <span>{isExportingPdf ? 'Menyusun PDF...' : 'Unduh PDF'}</span>
            </button>

            <button
              type="button"
              disabled={isUpcoming}
              onClick={handlePrintMinutes}
              title={isUpcoming ? 'Rapat belum dimulai (Upcoming)' : 'Cetak Notulensi lewat dialog print browser (dengan Footer Sistem)'}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white dark:bg-[#031e21] hover:bg-slate-50 dark:hover:bg-[#0b383d] disabled:opacity-50 disabled:cursor-not-allowed text-slate-800 dark:text-teal-100 border border-slate-300 dark:border-[#0f4950] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              <span>Cetak</span>
            </button>

            <button
              type="button"
              disabled={isUpcoming}
              onClick={handleOpenWahaModal}
              title={isUpcoming ? 'Rapat belum dimulai (Upcoming)' : 'Kirim ringkasan & gambar notulen ke grup WAHA'}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Kirim ke WAHA</span>
            </button>

            {onNavigateToReports && (
              <button
                type="button"
                onClick={onNavigateToReports}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-800 hover:bg-teal-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Berita Acara &amp; Laporan</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Clean Unboxed Metadata Strip */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600 dark:text-teal-200/80 pt-2 border-t border-slate-200 dark:border-[#0f4950]">
          <span>{formatIndonesianDay(currentMeeting.meeting_date, 'AHAD')}, {formatIndonesianDateLong(currentMeeting.meeting_date)}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{currentMeeting.start_time.slice(0, 5)}–{currentMeeting.end_time.slice(0, 5)} WIB</span>
          <span aria-hidden="true">·</span>
          <span>{currentMeeting.room}</span>
          <span aria-hidden="true">·</span>
          <span>Pimpinan: <strong className="text-slate-900 dark:text-white">{currentMeeting.leader_name}</strong></span>
          <span aria-hidden="true">·</span>
          <span>Notulis: <strong className="text-slate-900 dark:text-white">{currentMeeting.secretary_name || '-'}</strong></span>
        </div>
      </div>

      {/* Upcoming Guard Banner */}
      {isUpcoming && (
        <div className="p-3 bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 rounded-xl text-xs font-medium flex items-center gap-2.5">
          <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>
            <strong>Rapat Belum Dimulai (Upcoming):</strong> Ekspor PDF dan kirim ringkasan ke grup WhatsApp dinonaktifkan hingga rapat dimulai di menu Agenda Rapat.
          </span>
        </div>
      )}

      {/* Live Attendance Summary Strip (Single Elevation, Tabular Numerals) */}
      <div className="bg-white dark:bg-[#072b2f] border border-slate-200 dark:border-[#0f4950] rounded-xl p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3 className="text-xs font-bold text-slate-900 dark:text-white">
            Statistik Kehadiran Otomatis dari Presensi
          </h3>
          <span className="text-xs font-mono font-bold tabular-nums text-teal-700 dark:text-teal-300">
            Tingkat Kehadiran: {stats.rate}%
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#031e21] border border-slate-200 dark:border-[#0f4950]">
            <span className="text-[11px] text-slate-500 dark:text-teal-300/80 block">Total Undangan</span>
            <span className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">{stats.total}</span>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#031e21] border border-slate-200 dark:border-[#0f4950]">
            <span className="text-[11px] text-slate-500 dark:text-teal-300/80 block">Hadir Tepat</span>
            <span className="text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{stats.hadir}</span>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#031e21] border border-slate-200 dark:border-[#0f4950]">
            <span className="text-[11px] text-slate-500 dark:text-teal-300/80 block">Terlambat</span>
            <span className="text-base font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">{stats.terlambat}</span>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#031e21] border border-slate-200 dark:border-[#0f4950]">
            <span className="text-[11px] text-slate-500 dark:text-teal-300/80 block">Izin</span>
            <span className="text-base font-bold font-mono tabular-nums text-sky-700 dark:text-sky-400">{stats.izin}</span>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#031e21] border border-slate-200 dark:border-[#0f4950]">
            <span className="text-[11px] text-slate-500 dark:text-teal-300/80 block">Sakit</span>
            <span className="text-base font-bold font-mono tabular-nums text-indigo-700 dark:text-indigo-400">{stats.sakit}</span>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#031e21] border border-slate-200 dark:border-[#0f4950]">
            <span className="text-[11px] text-slate-500 dark:text-teal-300/80 block">Belum / Alpa</span>
            <span className="text-base font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400">{stats.tidakHadir}</span>
          </div>
        </div>
      </div>

      {/* Section 1: Nomor & Catatan Pembukaan */}
      <div className="bg-white dark:bg-[#072b2f] border border-slate-200 dark:border-[#0f4950] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-teal-100 mb-1.5">
              Nomor Berita Acara / Notulensi
            </label>
            <input
              type="text"
              value={minutes.minutes_number}
              onChange={(e) =>
                setMinutes((prev) => ({ ...prev, minutes_number: e.target.value }))
              }
              placeholder="001/BA-NOT/SMP/XII/2026"
              className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-3 py-2 text-xs font-mono font-semibold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-teal-500"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-teal-100 mb-1.5">
              Pembukaan &amp; Pengarahan Awal Rapat
            </label>
            <textarea
              rows={2}
              value={minutes.opening_notes}
              onChange={(e) =>
                setMinutes((prev) => ({ ...prev, opening_notes: e.target.value }))
              }
              placeholder="Tuliskan ringkasan pembukaan, sambutan pimpinan, dan tujuan rapat..."
              className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-teal-500 leading-relaxed"
            />
          </div>
        </div>
      </div>

      {/* Section 2: Poin Pembahasan & Jalannya Musyawarah */}
      <div className="bg-white dark:bg-[#072b2f] border border-slate-200 dark:border-[#0f4950] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-[#0f4950] pb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Agenda Pembahasan &amp; Jalannya Musyawarah
            </h3>
            <p className="text-xs text-slate-500 dark:text-teal-200/80 mt-0.5">
              Catat topik bahasan, pemateri, serta masukan atau dinamika diskusi peserta rapat.
            </p>
          </div>
          <button
            type="button"
            onClick={handleAddDiscussion}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-800 hover:bg-teal-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Tambah Bahasan</span>
          </button>
        </div>

        {minutes.discussion_items.length === 0 ? (
          <div className="py-6 text-center space-y-2 border border-dashed border-slate-300 dark:border-[#0f4950] rounded-xl">
            <ClipboardList className="w-6 h-6 text-slate-400 dark:text-teal-400 mx-auto" />
            <p className="text-xs text-slate-500 dark:text-teal-200/80">
              Belum ada poin pembahasan yang dicatat.
            </p>
            <button
              type="button"
              onClick={handleAddDiscussion}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-[#031e21] hover:bg-slate-200 dark:hover:bg-[#0b383d] text-slate-800 dark:text-teal-100 text-xs font-semibold border border-slate-300 dark:border-[#0f4950] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Catat Pembahasan Pertama</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-[#0f4950]">
            {minutes.discussion_items.map((item, idx) => (
              <div key={item.id} className="py-4 first:pt-1 last:pb-1 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold font-mono tabular-nums text-teal-700 dark:text-teal-300">
                    Topik #{idx + 1}
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleAddTopicSubItem(item.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-[#031e21] hover:bg-slate-200 dark:hover:bg-[#0b383d] border border-slate-300 dark:border-[#0f4950] text-[11px] font-semibold text-slate-800 dark:text-teal-100 whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Sub-Topik</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddTopicTable(item.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-[#031e21] hover:bg-slate-200 dark:hover:bg-[#0b383d] border border-slate-300 dark:border-[#0f4950] text-[11px] font-semibold text-slate-800 dark:text-teal-100 whitespace-nowrap cursor-pointer"
                    >
                      <Table2 className="w-3 h-3" />
                      <span>Tabel</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveDiscussion(item.id)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus</span>
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="sm:col-span-2">
                    <input
                      type="text"
                      value={item.topic}
                      onChange={(e) => handleUpdateDiscussion(item.id, 'topic', e.target.value)}
                      placeholder="Judul topik pembahasan (misal: Evaluasi Jadwal KBM Semester Genap)"
                      className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                  <div>
                    <input
                      type="text"
                      value={item.presenter || ''}
                      onChange={(e) => handleUpdateDiscussion(item.id, 'presenter', e.target.value)}
                      placeholder="Penyaji / Pembicara"
                      className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-teal-500"
                    />
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={item.summary}
                  onChange={(e) => handleUpdateDiscussion(item.id, 'summary', e.target.value)}
                  placeholder="Ringkasan uraian, tanya jawab, dan tanggapan peserta rapat..."
                  className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-teal-500 leading-relaxed"
                />

                {/* Inline Tables directly under Topik */}
                {item.tables && item.tables.length > 0 && (
                  <div className="space-y-2.5">
                    {item.tables.map((tbl) => (
                      <DiscussionTableEditor
                        key={tbl.id}
                        table={tbl}
                        onChange={(nextTbl) =>
                          handleUpdateTopicTables(
                            item.id,
                            (item.tables || []).map((t) => (t.id === tbl.id ? nextTbl : t))
                          )
                        }
                        onRemove={() =>
                          handleUpdateTopicTables(
                            item.id,
                            (item.tables || []).filter((t) => t.id !== tbl.id)
                          )
                        }
                      />
                    ))}
                  </div>
                )}

                {/* Recursive Nested Sub-Topics under Topik */}
                {item.sub_items && item.sub_items.length > 0 && (
                  <div className="space-y-3 pt-1">
                    {item.sub_items.map((sub, subIdx) => (
                      <DiscussionNodeEditor
                        key={sub.id}
                        node={sub}
                        numberLabel={`${idx + 1}.${subIdx + 1}`}
                        depth={1}
                        onChange={(nextSub) =>
                          handleUpdateTopicSubItems(
                            item.id,
                            (item.sub_items || []).map((s) => (s.id === sub.id ? nextSub : s))
                          )
                        }
                        onRemove={() =>
                          handleUpdateTopicSubItems(
                            item.id,
                            (item.sub_items || []).filter((s) => s.id !== sub.id)
                          )
                        }
                      />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Section 3: Butir Keputusan & Kesepakatan Rapat */}
      <div className="bg-white dark:bg-[#072b2f] border border-slate-200 dark:border-[#0f4950] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-[#0f4950] pb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Keputusan &amp; Kesepakatan Final Rapat
            </h3>
            <p className="text-xs text-slate-500 dark:text-teal-200/80 mt-0.5">
              Daftar keputusan resmi yang akan ditarik otomatis ke dalam Berita Acara Kegiatan.
            </p>
          </div>
          <button
            type="button"
            onClick={handleAddDecision}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-800 hover:bg-teal-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Tambah Keputusan</span>
          </button>
        </div>

        {minutes.decisions.length === 0 ? (
          <div className="py-5 text-center space-y-2 border border-dashed border-slate-300 dark:border-[#0f4950] rounded-xl">
            <ListChecks className="w-6 h-6 text-slate-400 dark:text-teal-400 mx-auto" />
            <p className="text-xs text-slate-500 dark:text-teal-200/80">
              Belum ada butir keputusan yang ditambahkan.
            </p>
            <button
              type="button"
              onClick={handleAddDecision}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-[#031e21] hover:bg-slate-200 dark:hover:bg-[#0b383d] text-slate-800 dark:text-teal-100 text-xs font-semibold border border-slate-300 dark:border-[#0f4950] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Keputusan Pertama</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {minutes.decisions.map((dec, idx) => (
              <div key={idx} className="flex items-start gap-2.5">
                <span className="mt-2 w-6 text-right font-mono tabular-nums text-xs font-bold text-slate-500 dark:text-teal-300 shrink-0">
                  {idx + 1}.
                </span>
                <input
                  type="text"
                  value={dec}
                  onChange={(e) => handleUpdateDecision(idx, e.target.value)}
                  placeholder="Tuliskan kesepakatan atau ketetapan hasil rapat..."
                  className="flex-1 bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-teal-500"
                />
                <button
                  type="button"
                  onClick={() => handleRemoveDecision(idx)}
                  className="p-2 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg cursor-pointer shrink-0"
                  title="Hapus butir keputusan"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Section 4: Tabel Tindak Lanjut (Action Items: PIC & Tenggat) */}
      <div className="bg-white dark:bg-[#072b2f] border border-slate-200 dark:border-[#0f4950] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-[#0f4950] pb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Tabel Tindak Lanjut (PIC &amp; Tenggat Waktu)
            </h3>
            <p className="text-xs text-slate-500 dark:text-teal-200/80 mt-0.5">
              Rencana aksi pasca-rapat lengkap dengan penanggung jawab (guru/staf), tenggat, dan status penyelesaian.
            </p>
          </div>
          <button
            type="button"
            onClick={handleAddActionItem}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-800 hover:bg-teal-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Tambah Tindak Lanjut</span>
          </button>
        </div>

        {minutes.action_items.length === 0 ? (
          <div className="py-5 text-center space-y-2 border border-dashed border-slate-300 dark:border-[#0f4950] rounded-xl">
            <Calendar className="w-6 h-6 text-slate-400 dark:text-teal-400 mx-auto" />
            <p className="text-xs text-slate-500 dark:text-teal-200/80">
              Belum ada tugas tindak lanjut yang ditetapkan.
            </p>
            <button
              type="button"
              onClick={handleAddActionItem}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-[#031e21] hover:bg-slate-200 dark:hover:bg-[#0b383d] text-slate-800 dark:text-teal-100 text-xs font-semibold border border-slate-300 dark:border-[#0f4950] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Buat Tindak Lanjut Pertama</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-200 dark:border-[#0f4950] rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-[#031e21] border-b border-slate-200 dark:border-[#0f4950] text-slate-700 dark:text-teal-200 font-semibold">
                  <th className="py-2.5 px-3 w-10 text-center">No</th>
                  <th className="py-2.5 px-3 min-w-[220px]">Uraian Tugas / Tindak Lanjut</th>
                  <th className="py-2.5 px-3 min-w-[190px]">Penanggung Jawab (PIC)</th>
                  <th className="py-2.5 px-3 w-40">Tenggat Waktu</th>
                  <th className="py-2.5 px-3 w-36">Status</th>
                  <th className="py-2.5 px-2 w-12 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#0f4950]">
                {minutes.action_items.map((item, idx) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-[#0b383d]/40">
                    <td className="py-2 px-3 text-center font-mono tabular-nums font-bold text-slate-500 dark:text-teal-300">
                      {idx + 1}
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        value={item.task}
                        onChange={(e) =>
                          handleUpdateActionItem(item.id, { task: e.target.value })
                        }
                        placeholder="Tugas yang harus dikerjakan..."
                        className="w-full bg-white dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-md px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-teal-500"
                      />
                    </td>
                    <td className="py-2 px-3 space-y-1">
                      <select
                        value={item.pic_teacher_id || ''}
                        onChange={(e) => handleSelectActionPic(item.id, e.target.value)}
                        className="w-full bg-white dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-md px-2 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-teal-500"
                      >
                        <option value="">-- Pilih Guru / Isi Manual --</option>
                        {allActiveTeachers.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name} ({t.role_title})
                          </option>
                        ))}
                      </select>
                      {!item.pic_teacher_id && (
                        <input
                          type="text"
                          value={item.pic_name}
                          onChange={(e) =>
                            handleUpdateActionItem(item.id, { pic_name: e.target.value })
                          }
                          placeholder="Nama PIC manual..."
                          className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-md px-2 py-1 text-[11px] text-slate-800 dark:text-teal-100 focus:outline-hidden focus:ring-2 focus:ring-teal-500"
                        />
                      )}
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="date"
                        value={item.due_date}
                        onChange={(e) =>
                          handleUpdateActionItem(item.id, { due_date: e.target.value })
                        }
                        className="w-full bg-white dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-md px-2 py-1.5 text-xs font-mono tabular-nums text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-teal-500"
                      />
                    </td>
                    <td className="py-2 px-3">
                      <select
                        value={item.status}
                        onChange={(e) =>
                          handleUpdateActionItem(item.id, {
                            status: e.target.value as ActionItemStatus,
                          })
                        }
                        className={`w-full border rounded-md px-2 py-1.5 text-xs font-semibold focus:outline-hidden focus:ring-2 focus:ring-teal-500 ${
                          item.status === 'done'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300'
                            : item.status === 'in_progress'
                            ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300'
                            : 'bg-white dark:bg-[#031e21] border-slate-300 dark:border-[#0f4950] text-slate-800 dark:text-teal-100'
                        }`}
                      >
                        <option value="pending">Belum Mulai</option>
                        <option value="in_progress">Dalam Proses</option>
                        <option value="done">Selesai</option>
                      </select>
                    </td>
                    <td className="py-2 px-2 text-center">
                      <button
                        type="button"
                        onClick={() => handleRemoveActionItem(item.id)}
                        className="p-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-md cursor-pointer"
                        title="Hapus baris tindak lanjut"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Section 5: Lampiran Foto Dokumentasi Kegiatan */}
      <div className="bg-white dark:bg-[#072b2f] border border-slate-200 dark:border-[#0f4950] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-[#0f4950] pb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Lampiran Foto Dokumentasi Kegiatan
            </h3>
            <p className="text-xs text-slate-500 dark:text-teal-200/80 mt-0.5">
              Maksimal {MAX_PHOTOS} foto per agenda (otomatis dikompresi agar ukuran PDF tetap ringan).
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-teal-300">
              {minutes.documentation_photos.length} / {MAX_PHOTOS} foto
            </span>
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handlePhotoFilesSelected}
              className="hidden"
            />
            <button
              type="button"
              disabled={isCompressingPhotos || minutes.documentation_photos.length >= MAX_PHOTOS}
              onClick={() => photoInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-800 hover:bg-teal-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{isCompressingPhotos ? 'Mengompresi...' : 'Unggah Foto'}</span>
            </button>
          </div>
        </div>

        {minutes.documentation_photos.length === 0 ? (
          <div
            onClick={() => photoInputRef.current?.click()}
            className="py-8 text-center space-y-2 border border-dashed border-slate-300 dark:border-[#0f4950] rounded-xl hover:bg-slate-50 dark:hover:bg-[#031e21]/60 transition-colors cursor-pointer"
          >
            <Camera className="w-7 h-7 text-slate-400 dark:text-teal-400 mx-auto" />
            <p className="text-xs font-medium text-slate-600 dark:text-teal-200">
              Klik untuk memilih foto dokumentasi rapat (JPG / PNG / WebP)
            </p>
            <p className="text-[11px] text-slate-400 dark:text-teal-300/70">
              Foto otomatis tampil di lampiran Berita Acara &amp; Laporan Lengkap
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {minutes.documentation_photos.map((photo, idx) => (
              <div
                key={photo.id}
                className="border border-slate-200 dark:border-[#0f4950] rounded-xl overflow-hidden bg-slate-50 dark:bg-[#031e21] flex flex-col"
              >
                <div className="relative aspect-4/3 bg-slate-200 dark:bg-[#02181a]">
                  <img
                    src={photo.data_url}
                    alt={photo.caption || `Dokumentasi ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemovePhoto(photo.id)}
                    className="absolute top-2 right-2 p-1.5 rounded-lg bg-slate-950/75 hover:bg-rose-700 text-white transition-colors cursor-pointer"
                    title="Hapus foto dokumentasi"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="p-2.5 space-y-1">
                  <label className="text-[10px] font-semibold text-slate-500 dark:text-teal-300/80 block">
                    Keterangan Foto #{idx + 1}
                  </label>
                  <input
                    type="text"
                    value={photo.caption}
                    onChange={(e) => handleUpdatePhotoCaption(photo.id, e.target.value)}
                    placeholder="Keterangan singkat foto..."
                    className="w-full bg-white dark:bg-[#072b2f] border border-slate-300 dark:border-[#0f4950] rounded-md px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Section 6: Catatan Penutup */}
      <div className="bg-white dark:bg-[#072b2f] border border-slate-200 dark:border-[#0f4950] rounded-xl p-4 sm:p-5 space-y-2">
        <label className="block text-xs font-semibold text-slate-700 dark:text-teal-100">
          Catatan Penutup Rapat
        </label>
        <textarea
          rows={2}
          value={minutes.closing_notes}
          onChange={(e) =>
            setMinutes((prev) => ({ ...prev, closing_notes: e.target.value }))
          }
          placeholder="Catatan penutupan kegiatan dan doa..."
          className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-teal-500"
        />
      </div>
      </div>

      {/* ===================================================================== */}
      {/* PRINT-ONLY CONTAINER (NOTULENSI CETAK BROWSER DENGAN FOOTER SISTEM)  */}
      {/* ===================================================================== */}
      <div className="hidden print:block report-printable-area bg-white text-slate-900 font-sans">
        <table className="w-full border-collapse border-none">
          <tbody>
            <tr className="print-wrapper-row">
              <td className="p-0 border-none">
                <div className="space-y-4">
                  {/* Kop Surat */}
                  <div className="border-b-4 border-double border-slate-900 pb-2.5 text-center relative font-serif">
                    <div className="absolute left-1 top-0.5 w-14 h-14 flex items-center justify-center">
                      {schoolProfile.logo_url ? (
                        <img src={schoolProfile.logo_url} alt="Logo Sekolah" className="w-full h-full object-contain" />
                      ) : null}
                    </div>
                    <div className="px-16">
                      <h2 className="text-sm font-black uppercase tracking-wider text-blue-950 leading-tight">
                        {schoolProfile.foundation_name || 'YAYASAN PENDIDIKAN'}
                      </h2>
                      <h1 className="text-lg font-black uppercase tracking-tight text-slate-900 leading-tight mt-0.5">
                        {schoolProfile.school_name || 'SEKOLAH'}
                      </h1>
                      <p className="text-[10.5px] text-slate-700 font-sans mt-1">
                        {schoolProfile.address} · NPSN: {schoolProfile.npsn}
                      </p>
                      <p className="text-[9.5px] text-slate-600 font-sans">
                        Telp: {schoolProfile.phone} · Email: {schoolProfile.email}
                      </p>
                    </div>
                  </div>

                  {/* Judul & Nomor */}
                  <div className="text-center space-y-0.5">
                    <h2 className="text-base font-black uppercase underline tracking-wider text-slate-900">
                      NOTULENSI RAPAT KEGIATAN
                    </h2>
                    <p className="text-xs font-mono text-slate-700">
                      Nomor: {minutes.minutes_number || '-'}
                    </p>
                  </div>

                  {/* Identitas & Statistik Kehadiran */}
                  <div className="border border-slate-400 rounded-lg p-3 text-xs space-y-1.5 bg-white">
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                      <div><span className="text-slate-600">Agenda:</span> <strong>{currentMeeting.title}</strong></div>
                      <div><span className="text-slate-600">Hari / Tanggal:</span> <strong>{formatIndonesianDay(currentMeeting.meeting_date, 'AHAD')}, {formatIndonesianDateLong(currentMeeting.meeting_date)}</strong></div>
                      <div><span className="text-slate-600">Waktu &amp; Tempat:</span> <strong>{currentMeeting.start_time.slice(0, 5)}–{currentMeeting.end_time.slice(0, 5)} WIB · {currentMeeting.room}</strong></div>
                      <div><span className="text-slate-600">Pimpinan / Notulis:</span> <strong>{currentMeeting.leader_name} / {currentMeeting.secretary_name || '-'}</strong></div>
                    </div>
                    <div className="pt-1.5 border-t border-slate-300 font-mono text-[10.5px] text-slate-800">
                      Kehadiran: Hadir {stats.hadir + stats.terlambat}/{stats.total} ({stats.rate}%) · Tepat Waktu {stats.hadir} · Terlambat {stats.terlambat} · Izin/Sakit {stats.izin + stats.sakit} · Tidak Hadir {stats.tidakHadir}
                    </div>
                  </div>

                  {minutes.opening_notes.trim() && (
                    <div className="text-xs space-y-1">
                      <h4 className="font-bold uppercase tracking-wide text-[11px] text-slate-900">I. Pembukaan</h4>
                      <p className="text-slate-800 leading-relaxed whitespace-pre-line">{minutes.opening_notes}</p>
                    </div>
                  )}

                  <div className="text-xs space-y-1.5">
                    <h4 className="font-bold uppercase tracking-wide text-[11px] text-slate-900">II. Jalannya Pembahasan</h4>
                    <DiscussionOutlinePrint
                      discussionItems={minutes.discussion_items}
                      emptyText="Tidak ada catatan pembahasan tambahan."
                    />
                  </div>

                  <div className="text-xs space-y-1.5 page-break-inside-avoid">
                    <h4 className="font-bold uppercase tracking-wide text-[11px] text-slate-900">III. Keputusan &amp; Kesepakatan</h4>
                    {minutes.decisions.filter((d) => d.trim()).length === 0 ? (
                      <p className="text-slate-500 italic">Belum ada butir keputusan tercatat.</p>
                    ) : (
                      <ol className="list-decimal pl-5 space-y-1 text-slate-900">
                        {minutes.decisions.filter((d) => d.trim()).map((dec, idx) => (
                          <li key={idx}>{dec}</li>
                        ))}
                      </ol>
                    )}
                  </div>

                  {minutes.action_items.filter((a) => a.task.trim()).length > 0 && (
                    <div className="text-xs space-y-1.5 page-break-inside-avoid">
                      <h4 className="font-bold uppercase tracking-wide text-[11px] text-slate-900">IV. Rencana Tindak Lanjut</h4>
                      <table className="w-full border-collapse border border-slate-400 text-[11px]">
                        <thead>
                          <tr className="bg-slate-100 text-slate-900 font-bold">
                            <th className="border border-slate-400 py-1 px-2 w-8 text-center">No</th>
                            <th className="border border-slate-400 py-1 px-2 text-left">Uraian Tugas</th>
                            <th className="border border-slate-400 py-1 px-2 text-left w-36">PIC</th>
                            <th className="border border-slate-400 py-1 px-2 text-center w-24">Tenggat</th>
                            <th className="border border-slate-400 py-1 px-2 text-center w-24">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {minutes.action_items
                            .filter((a) => a.task.trim())
                            .map((item, idx) => (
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
                    <div className="text-xs space-y-1">
                      <h4 className="font-bold uppercase tracking-wide text-[11px] text-slate-900">V. Penutup</h4>
                      <p className="text-slate-800 leading-relaxed whitespace-pre-line">{minutes.closing_notes}</p>
                    </div>
                  )}

                  {/* Pengesahan E-Sign Menempel Langsung Setelah Section Sebelumnya */}
                  <div className="pt-4 w-full signature-block page-break-inside-avoid break-inside-avoid">
                    <table className="w-full text-center text-xs border-none signature-table">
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

                  {minutes.documentation_photos.length > 0 && (
                    <div className="pt-4 space-y-2.5 page-break-inside-avoid">
                      <h4 className="font-bold uppercase tracking-wide text-[11px] text-slate-900">
                        VI. Lampiran Foto Dokumentasi Kegiatan
                      </h4>
                      <div className="grid grid-cols-2 gap-3">
                        {minutes.documentation_photos.map((photo, idx) => (
                          <div key={photo.id} className="border border-slate-300 rounded-lg overflow-hidden bg-white page-break-inside-avoid">
                            <img src={photo.data_url} alt={photo.caption || `Foto ${idx + 1}`} className="w-full h-44 object-cover" />
                            <div className="p-1.5 text-[10.5px] text-slate-800 border-t border-slate-200">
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
          </tbody>
          <tfoot className="hidden print:table-footer-group print-footer-reserve">
            <tr>
              <td className="p-0 border-none">
                <div className="h-[13mm]" aria-hidden="true" />
              </td>
            </tr>
          </tfoot>
        </table>

        {/* Standardized System Print Footer */}
        <div className="pt-1.5 border-t-2 border-slate-400 text-[9px] text-slate-800 flex justify-between items-center print-doc-footer">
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

      {/* ===================================================================== */}
      {/* HIDDEN / OFF-SCREEN A4 CAPTURE TEMPLATES FOR PDF & WAHA IMAGE EXPORT  */}
      {/* ===================================================================== */}
      <div className="fixed -left-[10000px] top-0 pointer-events-none opacity-100" aria-hidden="true">
        {/* Page 1: Lembar Notulensi Rapat A4 */}
        <div
          ref={page1ExportRef}
          className="infographic-light-card bg-white text-slate-900 w-[794px] min-h-[1123px] p-[48px] flex flex-col font-sans"
        >
          <div className="space-y-4">
            {/* Kop Surat Resmi */}
            <div className="border-b-4 border-double border-slate-900 pb-3 text-center relative font-serif">
              <div className="absolute left-0 top-0 w-16 h-16 flex items-center justify-center">
                {schoolProfile.logo_url ? (
                  <img
                    src={schoolProfile.logo_url}
                    alt="Logo Sekolah"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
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

            {/* Judul & Nomor */}
            <div className="text-center space-y-1">
              <h2 className="text-base font-black uppercase underline tracking-wider text-slate-900">
                NOTULENSI RAPAT KEGIATAN
              </h2>
              <p className="text-xs font-mono text-slate-700">
                Nomor: {minutes.minutes_number || '-'}
              </p>
            </div>

            {/* Identitas & Statistik Kehadiran */}
            <div className="border border-slate-300 rounded-lg p-3.5 text-xs space-y-2 bg-slate-50">
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                <div><span className="text-slate-500">Agenda:</span> <strong>{currentMeeting.title}</strong></div>
                <div><span className="text-slate-500">Hari / Tanggal:</span> <strong>{formatIndonesianDay(currentMeeting.meeting_date, 'AHAD')}, {formatIndonesianDateLong(currentMeeting.meeting_date)}</strong></div>
                <div><span className="text-slate-500">Waktu &amp; Tempat:</span> <strong>{currentMeeting.start_time.slice(0, 5)}–{currentMeeting.end_time.slice(0, 5)} WIB · {currentMeeting.room}</strong></div>
                <div><span className="text-slate-500">Pimpinan / Notulis:</span> <strong>{currentMeeting.leader_name} / {currentMeeting.secretary_name || '-'}</strong></div>
              </div>
              <div className="pt-2 border-t border-slate-200 font-mono text-[11px] text-slate-800">
                Kehadiran: Hadir {stats.hadir + stats.terlambat}/{stats.total} ({stats.rate}%) · Tepat Waktu {stats.hadir} · Terlambat {stats.terlambat} · Izin/Sakit {stats.izin + stats.sakit} · Tidak Hadir {stats.tidakHadir}
              </div>
            </div>

            {/* Pembukaan */}
            {minutes.opening_notes.trim() && (
              <div className="text-xs space-y-1">
                <h4 className="font-bold uppercase tracking-wide text-[11px] text-slate-900">I. Pembukaan</h4>
                <p className="text-slate-800 leading-relaxed whitespace-pre-line">{minutes.opening_notes}</p>
              </div>
            )}

            {/* Pembahasan (Hierarkis + Tabel Sisipan) */}
            <div className="text-xs space-y-1.5">
              <h4 className="font-bold uppercase tracking-wide text-[11px] text-slate-900">II. Jalannya Pembahasan</h4>
              <DiscussionOutlinePrint
                discussionItems={minutes.discussion_items}
                emptyText="Tidak ada catatan pembahasan tambahan."
              />
            </div>

            {/* Keputusan */}
            <div className="text-xs space-y-1.5">
              <h4 className="font-bold uppercase tracking-wide text-[11px] text-slate-900">III. Keputusan &amp; Kesepakatan</h4>
              {minutes.decisions.filter((d) => d.trim()).length === 0 ? (
                <p className="text-slate-500 italic">Belum ada butir keputusan tercatat.</p>
              ) : (
                <ol className="list-decimal pl-5 space-y-1 text-slate-900">
                  {minutes.decisions.filter((d) => d.trim()).map((dec, idx) => (
                    <li key={idx}>{dec}</li>
                  ))}
                </ol>
              )}
            </div>

            {/* Tindak Lanjut */}
            {minutes.action_items.filter((a) => a.task.trim()).length > 0 && (
              <div className="text-xs space-y-1.5">
                <h4 className="font-bold uppercase tracking-wide text-[11px] text-slate-900">IV. Rencana Tindak Lanjut</h4>
                <table className="w-full border-collapse border border-slate-400 text-[11px]">
                  <thead>
                    <tr className="bg-slate-100 text-slate-900 font-bold">
                      <th className="border border-slate-400 py-1 px-2 w-8 text-center">No</th>
                      <th className="border border-slate-400 py-1 px-2 text-left">Uraian Tugas</th>
                      <th className="border border-slate-400 py-1 px-2 text-left w-36">PIC</th>
                      <th className="border border-slate-400 py-1 px-2 text-center w-24">Tenggat</th>
                      <th className="border border-slate-400 py-1 px-2 text-center w-24">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {minutes.action_items
                      .filter((a) => a.task.trim())
                      .map((item, idx) => (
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

            {/* Penutup */}
            {minutes.closing_notes.trim() && (
              <div className="text-xs space-y-1">
                <h4 className="font-bold uppercase tracking-wide text-[11px] text-slate-900">V. Penutup</h4>
                <p className="text-slate-800 leading-relaxed whitespace-pre-line">{minutes.closing_notes}</p>
              </div>
            )}

            {/* TTD 3 Kolom menempel langsung tepat di akhir section sebelumnya */}
            <div className="mt-6 pt-4">
              <table className="w-full text-center text-xs">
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

        {/* Page 2: Lampiran Foto Dokumentasi A4 */}
        {minutes.documentation_photos.length > 0 && (
          <div
            ref={page2ExportRef}
            className="infographic-light-card bg-white text-slate-900 w-[794px] min-h-[1123px] p-[48px] flex flex-col font-sans"
          >
            <div className="space-y-5">
              <div className="border-b-2 border-slate-800 pb-2 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-black uppercase tracking-wide text-slate-900">
                    LAMPIRAN DOKUMENTASI KEGIATAN
                  </h2>
                  <p className="text-xs text-slate-600">{currentMeeting.title} · {formatIndonesianDateLong(currentMeeting.meeting_date)}</p>
                </div>
                <span className="text-xs font-mono text-slate-600">{minutes.minutes_number}</span>
              </div>

              <div className="grid grid-cols-2 gap-4">
                {minutes.documentation_photos.map((photo, idx) => (
                  <div key={photo.id} className="border border-slate-300 rounded-lg overflow-hidden bg-white">
                    <img
                      src={photo.data_url}
                      alt={photo.caption || `Foto ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-56 object-cover"
                    />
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
      </div>

      {/* WAHA Send Modal */}
      {isWahaSendOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 dark:bg-black/80 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#072b2f] border border-slate-200 dark:border-[#0f4950] rounded-xl shadow-2xl max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-[#0f4950] flex items-center justify-between bg-slate-50 dark:bg-[#031e21]">
              <div className="flex items-center gap-2">
                <Send className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Kirim Notulensi ke Grup WhatsApp (WAHA)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsWahaSendOpen(false)}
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
                    value={selectedGroupId}
                    onChange={(e) => setSelectedGroupId(e.target.value)}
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
                    value={selectedGroupId}
                    onChange={(e) => setSelectedGroupId(e.target.value)}
                    placeholder="120363024823924@g.us"
                    className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-teal-500"
                  />
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-teal-100 mb-1.5">
                  Format Pengiriman
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setWahaSendMode('summary_with_image')}
                    className={`p-2.5 rounded-lg border text-left font-medium transition-colors cursor-pointer ${
                      wahaSendMode === 'summary_with_image'
                        ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-500 text-teal-900 dark:text-white'
                        : 'bg-white dark:bg-[#031e21] border-slate-300 dark:border-[#0f4950] text-slate-700 dark:text-teal-200'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold">
                      <ImageIcon className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                      <span>Ringkasan + Gambar Notulen</span>
                    </div>
                    <p className="text-[11px] opacity-80 mt-0.5">
                      Kirim teks ringkasan plus gambar lembar notulen &amp; lampiran foto.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setWahaSendMode('summary_only')}
                    className={`p-2.5 rounded-lg border text-left font-medium transition-colors cursor-pointer ${
                      wahaSendMode === 'summary_only'
                        ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-500 text-teal-900 dark:text-white'
                        : 'bg-white dark:bg-[#031e21] border-slate-300 dark:border-[#0f4950] text-slate-700 dark:text-teal-200'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold">
                      <FileText className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                      <span>Ringkasan Teks Saja</span>
                    </div>
                    <p className="text-[11px] opacity-80 mt-0.5">
                      Hanya teks keputusan, statistik hadir, dan daftar tindak lanjut.
                    </p>
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-teal-100 mb-1.5">
                  Pratinjau &amp; Edit Pesan WhatsApp
                </label>
                <textarea
                  rows={8}
                  value={wahaMessageDraft}
                  onChange={(e) => setWahaMessageDraft(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#031e21] border border-slate-300 dark:border-[#0f4950] rounded-lg px-3 py-2 text-xs font-mono text-slate-900 dark:text-teal-50 focus:outline-hidden focus:ring-2 focus:ring-teal-500 leading-relaxed"
                />
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 dark:border-[#0f4950] bg-slate-50 dark:bg-[#031e21] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsWahaSendOpen(false)}
                className="px-4 py-2 rounded-lg bg-white dark:bg-[#072b2f] border border-slate-300 dark:border-[#0f4950] text-xs font-semibold text-slate-700 dark:text-teal-100 hover:bg-slate-100 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isSendingWaha}
                onClick={handleSendMinutesToWaha}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
              >
                {isSendingWaha ? (
                  <span>Mengirim...</span>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Kirim Sekarang</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
