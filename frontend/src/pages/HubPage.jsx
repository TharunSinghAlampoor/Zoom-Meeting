import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowUp,
  ArrowUpDown,
  FileSpreadsheet,
  FileText,
  Film,
  FolderOpen,
  NotebookPen,
  PenTool,
  Plus,
  Search,
  Table2,
  Trash2,
} from 'lucide-react';
import { extractApiError } from '../api/errors';
import {
  createAsset,
  deleteAsset,
  getAsset,
  getAssets,
  updateAsset,
} from '../api/hubAssets';
import { Modal } from '../components/common/Modal';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../hooks/useAuth';

const SIDEBAR_NAV = [
  { key: 'all', label: 'All files', Icon: FolderOpen, typeFilter: null },
  { key: 'DOCUMENT', label: 'Documents', Icon: FileText, typeFilter: 'DOCUMENT' },
  { key: 'SPREADSHEET', label: 'Spreadsheets', Icon: FileSpreadsheet, typeFilter: 'SPREADSHEET' },
  { key: 'DATA_TABLE', label: 'Data tables', Icon: Table2, typeFilter: 'DATA_TABLE' },
  { key: 'WHITEBOARD', label: 'Whiteboards', Icon: PenTool, typeFilter: 'WHITEBOARD' },
  { key: 'NOTES', label: 'My Notes', Icon: NotebookPen, typeFilter: 'NOTES' },
  { key: 'CLIP', label: 'Clips', Icon: Film, typeFilter: 'CLIP' },
];

const CREATION_TOOLS = [
  { type: 'DOCUMENT', label: 'Document', defaultTitle: 'Untitled Document', Icon: FileText, color: 'text-[#0B5CFF] bg-[#E6F0FF]' },
  { type: 'SPREADSHEET', label: 'Spreadsheet', defaultTitle: 'Untitled Spreadsheet', Icon: FileSpreadsheet, color: 'text-emerald-600 bg-emerald-50' },
  { type: 'DATA_TABLE', label: 'Data tables', defaultTitle: 'Untitled Data Table', Icon: Table2, color: 'text-indigo-600 bg-indigo-50' },
  { type: 'WHITEBOARD', label: 'Whiteboards', defaultTitle: 'Untitled Whiteboard', Icon: PenTool, color: 'text-amber-600 bg-amber-50' },
  { type: 'NOTES', label: 'My Notes', defaultTitle: 'Untitled Note', Icon: NotebookPen, color: 'text-purple-600 bg-purple-50' },
  { type: 'CLIP', label: 'Clips', defaultTitle: 'Untitled Clip', Icon: Film, color: 'text-rose-600 bg-rose-50' },
];

const WHITEBOARD_COLORS = [
  { hex: '#111827', label: 'Black' },
  { hex: '#0B5CFF', label: 'Blue' },
  { hex: '#DC2626', label: 'Red' },
  { hex: '#16A34A', label: 'Green' },
];

function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatRelativeTime(iso) {
  if (!iso) return 'Just now';
  const ts = new Date(iso).getTime();
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Updated just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} minute${diffMin === 1 ? '' : 's'} ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} hour${diffHr === 1 ? '' : 's'} ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay} day${diffDay === 1 ? '' : 's'} ago`;
  const diffMonth = Math.floor(diffDay / 30);
  if (diffMonth < 12) return `${diffMonth} month${diffMonth === 1 ? '' : 's'} ago`;
  const diffYear = Math.floor(diffMonth / 12);
  return `${diffYear} year${diffYear === 1 ? '' : 's'} ago`;
}

function isSameDay(aIso, bDate) {
  if (!aIso) return false;
  const a = new Date(aIso);
  return (
    a.getFullYear() === bDate.getFullYear() &&
    a.getMonth() === bDate.getMonth() &&
    a.getDate() === bDate.getDate()
  );
}

function WhiteboardCanvas({ initialJson, onChange }) {
  const canvasRef = useRef(null);
  const drawingRef = useRef(false);
  const currentStrokeRef = useRef(null);
  const strokesRef = useRef([]);
  const [strokeColor, setStrokeColor] = useState('#111827');

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (const stroke of strokesRef.current) {
      if (!stroke.points || stroke.points.length === 0) continue;
      ctx.strokeStyle = stroke.color || '#111827';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      stroke.points.forEach(([x, y], idx) => {
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      if (stroke.points.length === 1) {
        ctx.lineTo(stroke.points[0][0] + 0.5, stroke.points[0][1] + 0.5);
      }
      ctx.stroke();
    }
  }, []);

  useEffect(() => {
    try {
      const parsed = initialJson ? JSON.parse(initialJson) : null;
      strokesRef.current = Array.isArray(parsed?.strokes) ? parsed.strokes : [];
    } catch {
      strokesRef.current = [];
    }
    redraw();
  }, [initialJson, redraw]);

  const getCoords = (e) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return [
      Math.round((e.clientX - rect.left) * scaleX * 10) / 10,
      Math.round((e.clientY - rect.top) * scaleY * 10) / 10,
    ];
  };

  const emitChange = () => {
    onChange?.(JSON.stringify({ strokes: strokesRef.current }));
  };

  const handlePointerDown = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drawingRef.current = true;
    const point = getCoords(e);
    const stroke = { color: strokeColor, points: [point] };
    currentStrokeRef.current = stroke;
    strokesRef.current = [...strokesRef.current, stroke];
    redraw();
  };

  const handlePointerMove = (e) => {
    if (!drawingRef.current || !currentStrokeRef.current) return;
    const point = getCoords(e);
    currentStrokeRef.current.points.push(point);
    redraw();
  };

  const finishStroke = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    currentStrokeRef.current = null;
    emitChange();
  };

  const handleClear = () => {
    strokesRef.current = [];
    redraw();
    emitChange();
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-[#6B7280]">Pen:</span>
          {WHITEBOARD_COLORS.map((c) => (
            <button
              key={c.hex}
              type="button"
              aria-label={`Color ${c.label}`}
              aria-pressed={strokeColor === c.hex}
              onClick={() => setStrokeColor(c.hex)}
              className={`h-7 w-7 rounded-full border-2 transition ${
                strokeColor === c.hex ? 'scale-110 border-[#0B5CFF] ring-2 ring-[#DBEAFE]' : 'border-white'
              }`}
              style={{ backgroundColor: c.hex }}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={handleClear}
          className="min-h-[36px] rounded-lg border border-[#E5E7EB] bg-white px-3 py-1 text-xs font-medium text-[#111827] hover:bg-[#F2F3F5]"
        >
          Clear
        </button>
      </div>

      <canvas
        ref={canvasRef}
        width={680}
        height={340}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        aria-label="Whiteboard drawing canvas"
        className="w-full cursor-crosshair rounded-xl border border-[#E5E7EB] bg-white touch-none"
      />
    </div>
  );
}

export function HubPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [searchParams] = useSearchParams();

  const initialType = searchParams.get('type') || null;
  const initialQ = searchParams.get('q') || '';

  const [typeFilter, setTypeFilter] = useState(() => initialType);
  const [searchQuery, setSearchQuery] = useState(initialQ);
  const [sortDesc, setSortDesc] = useState(true);

  const [assets, setAssets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [creatingType, setCreatingType] = useState(null);

  // Asset Detail Editor Modal
  const [editingAsset, setEditingAsset] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContentJson, setEditContentJson] = useState('');
  const [editFileUrl, setEditFileUrl] = useState('');
  const [savingAsset, setSavingAsset] = useState(false);
  const [deletingAsset, setDeletingAsset] = useState(false);

  const loadAssets = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await getAssets(typeFilter || undefined);
      setAssets(list);
    } catch (err) {
      const msg = extractApiError(err, 'Failed to load Hub assets.');
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [typeFilter, toast]);

  useEffect(() => {
    loadAssets();
  }, [loadAssets]);

  useEffect(() => {
    const paramType = searchParams.get('type');
    const paramQ = searchParams.get('q');
    if (paramType !== null) {
      setTypeFilter(paramType || null);
    }
    if (paramQ !== null) {
      setSearchQuery(paramQ);
    }
  }, [searchParams]);

  const openAssetDetail = async (assetId) => {
    try {
      const full = await getAsset(assetId);
      setEditingAsset(full);
      setEditTitle(full.title || '');
      setEditContentJson(full.contentJson || '');
      setEditFileUrl(full.fileUrl || '');
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to open asset details.'));
    }
  };

  const handleQuickCreate = async (tool) => {
    setHeaderMenuOpen(false);
    setCreatingType(tool.type);
    try {
      const customTitle = titleDraft.trim();
      const created = await createAsset({
        title: customTitle || tool.defaultTitle,
        type: tool.type,
        contentJson: tool.type === 'WHITEBOARD' ? JSON.stringify({ strokes: [] }) : '',
      });
      setTitleDraft('');
      toast.success(`Created ${created.title}`);
      await loadAssets();
      await openAssetDetail(created.id);
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to create Hub asset.'));
    } finally {
      setCreatingType(null);
    }
  };

  const handleSaveAsset = async (e) => {
    e?.preventDefault();
    if (!editingAsset) return;
    if (!editTitle.trim()) {
      toast.error('Title cannot be blank');
      return;
    }
    setSavingAsset(true);
    try {
      const updated = await updateAsset(editingAsset.id, {
        title: editTitle.trim(),
        type: editingAsset.type,
        contentJson: editContentJson,
        fileUrl: editFileUrl.trim() || null,
      });
      setEditingAsset(updated);
      toast.success('Asset saved');
      await loadAssets();
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to save asset.'));
    } finally {
      setSavingAsset(false);
    }
  };

  const handleDeleteAsset = async () => {
    if (!editingAsset) return;
    setDeletingAsset(true);
    try {
      await deleteAsset(editingAsset.id);
      toast.success('Asset deleted');
      setEditingAsset(null);
      await loadAssets();
    } catch (err) {
      toast.error(extractApiError(err, 'Unable to delete asset.'));
    } finally {
      setDeletingAsset(false);
    }
  };

  const visibleAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...assets]
      .filter((a) => !q || String(a.title || '').toLowerCase().includes(q))
      .sort((a, b) => {
        const diff = new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt);
        return sortDesc ? diff : -diff;
      });
  }, [assets, searchQuery, sortDesc]);

  const todayDate = useMemo(() => new Date(), []);
  const todayAssets = useMemo(
    () => visibleAssets.filter((a) => isSameDay(a.createdAt || a.updatedAt, todayDate)),
    [visibleAssets, todayDate]
  );
  const earlierAssets = useMemo(
    () => visibleAssets.filter((a) => !isSameDay(a.createdAt || a.updatedAt, todayDate)),
    [visibleAssets, todayDate]
  );

  const creatorName = user?.fullName || user?.name || 'You';

  const getTypeIcon = (type) => {
    const found = CREATION_TOOLS.find((t) => t.type === type);
    const IconComp = found ? found.Icon : FileText;
    return <IconComp className="h-4 w-4 text-[#0B5CFF]" />;
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#F7F8FA]">
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Left Sidebar (only real HubAsset.AssetType filters) */}
        <aside className="flex shrink-0 flex-col border-b border-[#E5E7EB] bg-[#F2F3F5] p-3 md:w-[260px] md:border-b-0 md:border-r lg:w-[280px]">
          <div className="relative flex items-center justify-between gap-2 px-1 pb-2">
            <h1 className="text-lg font-bold text-[#111827]">Hub</h1>
            <button
              type="button"
              onClick={() => setHeaderMenuOpen((prev) => !prev)}
              aria-label="Create new Hub asset"
              className="flex h-10 w-10 min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-[#0B5CFF] text-white shadow-sm hover:bg-[#094ED4]"
            >
              <Plus className="h-5 w-5" />
            </button>

            {headerMenuOpen && (
              <div className="absolute right-0 top-12 z-40 w-52 rounded-xl border border-[#E5E7EB] bg-white p-1.5 shadow-xl">
                {CREATION_TOOLS.map((tool) => (
                  <button
                    key={tool.type}
                    type="button"
                    onClick={() => handleQuickCreate(tool)}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-[#111827] hover:bg-[#F7F8FA]"
                  >
                    <tool.Icon className="h-4 w-4 text-[#0B5CFF]" />
                    <span>{tool.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Hub files..."
              aria-label="Filter hub assets by title"
              className="h-9 w-full rounded-lg border border-[#E5E7EB] bg-white pl-9 pr-3 text-xs text-[#111827] placeholder:text-[#6B7280] focus:border-[#0B5CFF] focus:outline-none"
            />
          </div>

          <nav
            aria-label="Hub asset type filters"
            className="flex gap-1.5 overflow-x-auto pb-1 md:flex-col md:overflow-visible no-scrollbar"
          >
            {SIDEBAR_NAV.map((item) => {
              const isActive = typeFilter === item.typeFilter;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTypeFilter(item.typeFilter)}
                  className={`flex min-h-[38px] shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left text-sm transition ${
                    isActive
                      ? 'bg-[#E6F0FF] font-semibold text-[#0B5CFF]'
                      : 'text-[#374151] hover:bg-white/70'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <item.Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Hub Area */}
        <section className="min-w-0 flex-1 overflow-y-auto bg-white p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-[960px] space-y-8">
            {/* Quick Create Bar */}
            <div>
              <h2 className="text-center text-2xl font-bold text-[#111827] sm:text-3xl">
                Create in Hub
              </h2>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (titleDraft.trim()) {
                    handleQuickCreate(CREATION_TOOLS[4]);
                  }
                }}
                className="mt-5 flex items-center gap-2 rounded-2xl border border-[#E5E7EB] bg-[#F7F8FA] px-4 py-2.5 shadow-sm focus-within:border-[#0B5CFF] focus-within:bg-white"
              >
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  placeholder="Enter a title and choose a creation tool below (or press Enter for a Note)..."
                  aria-label="New asset title"
                  className="min-w-0 flex-1 bg-transparent text-sm text-[#111827] placeholder:text-[#6B7280] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!titleDraft.trim()}
                  aria-label="Create note from title"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0B5CFF] text-white transition hover:bg-[#094ED4] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              </form>

              {/* Creation Tools Row */}
              <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-6">
                {CREATION_TOOLS.map((tool) => (
                  <button
                    key={tool.type}
                    type="button"
                    disabled={creatingType === tool.type}
                    onClick={() => handleQuickCreate(tool)}
                    className="flex min-h-[76px] flex-col items-center justify-center gap-2 rounded-xl border border-[#E5E7EB] bg-white p-3 text-center transition hover:border-[#2D8CFF] hover:shadow-sm disabled:opacity-60"
                  >
                    <span
                      className={`flex h-10 w-10 items-center justify-center rounded-xl ${tool.color}`}
                    >
                      <tool.Icon className="h-5 w-5" />
                    </span>
                    <span className="text-xs font-medium text-[#111827]">{tool.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Recent Section */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-base font-semibold text-[#111827]">
                  Assets ({visibleAssets.length})
                </h3>
                <select
                  aria-label="Filter by asset type"
                  value={typeFilter || ''}
                  onChange={(e) => setTypeFilter(e.target.value || null)}
                  className="h-9 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-xs text-[#111827] focus:border-[#0B5CFF] focus:outline-none"
                >
                  <option value="">All types</option>
                  <option value="DOCUMENT">Document</option>
                  <option value="SPREADSHEET">Spreadsheet</option>
                  <option value="DATA_TABLE">Data table</option>
                  <option value="WHITEBOARD">Whiteboard</option>
                  <option value="NOTES">Notes</option>
                  <option value="CLIP">Clips</option>
                </select>
              </div>

              {loading ? (
                <div className="mt-4 space-y-2">
                  <div className="h-12 animate-pulse rounded-xl bg-[#F2F3F5]" />
                  <div className="h-12 animate-pulse rounded-xl bg-[#F2F3F5]" />
                </div>
              ) : error ? (
                <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                  {error}
                </div>
              ) : (
                <div className="mt-4 overflow-x-auto rounded-xl border border-[#E5E7EB]">
                  <table className="w-full min-w-[540px] border-collapse text-left text-sm">
                    <thead className="border-b border-[#E5E7EB] bg-[#F7F8FA] text-xs font-medium text-[#6B7280]">
                      <tr>
                        <th className="px-4 py-3">Name</th>
                        <th className="px-4 py-3">Creator</th>
                        <th className="px-4 py-3">Type</th>
                        <th className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => setSortDesc((s) => !s)}
                            className="inline-flex items-center gap-1 hover:text-[#111827]"
                          >
                            <span>Last activity</span>
                            <ArrowUpDown className="h-3.5 w-3.5" />
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      {visibleAssets.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-4 py-10 text-center text-sm text-[#6B7280]">
                            No files yet. Create your first document, whiteboard, or note above.
                          </td>
                        </tr>
                      ) : (
                        <>
                          {todayAssets.length > 0 && (
                            <>
                              <tr className="bg-[#F9FAFB]">
                                <td colSpan={4} className="px-4 py-1.5 text-xs font-semibold text-[#6B7280]">
                                  Today
                                </td>
                              </tr>
                              {todayAssets.map((asset) => (
                                <tr
                                  key={asset.id}
                                  onClick={() => openAssetDetail(asset.id)}
                                  className="cursor-pointer transition hover:bg-[#F7F8FA]"
                                >
                                  <td className="px-4 py-3 font-medium text-[#111827]">
                                    <span className="flex items-center gap-2.5">
                                      {getTypeIcon(asset.type)}
                                      <span className="truncate">{asset.title}</span>
                                    </span>
                                  </td>
                                  <td className="px-4 py-3 text-[#374151]">
                                    <span className="flex items-center gap-2">
                                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0B5CFF] text-[10px] font-semibold text-white">
                                        {getInitials(creatorName)}
                                      </span>
                                      <span className="truncate">{creatorName}</span>
                                    </span>
                                  </td>
                                  <td className="px-4 py-3 text-xs text-[#6B7280]">{asset.type}</td>
                                  <td className="px-4 py-3 text-xs text-[#6B7280]">
                                    {formatRelativeTime(asset.updatedAt || asset.createdAt)}
                                  </td>
                                </tr>
                              ))}
                            </>
                          )}

                          {earlierAssets.length > 0 && (
                            <>
                              <tr className="bg-[#F9FAFB]">
                                <td colSpan={4} className="px-4 py-1.5 text-xs font-semibold text-[#6B7280]">
                                  Earlier
                                </td>
                              </tr>
                              {earlierAssets.map((asset) => (
                                <tr
                                  key={asset.id}
                                  onClick={() => openAssetDetail(asset.id)}
                                  className="cursor-pointer transition hover:bg-[#F7F8FA]"
                                >
                                  <td className="px-4 py-3 font-medium text-[#111827]">
                                    <span className="flex items-center gap-2.5">
                                      {getTypeIcon(asset.type)}
                                      <span className="truncate">{asset.title}</span>
                                    </span>
                                  </td>
                                  <td className="px-4 py-3 text-[#374151]">
                                    <span className="flex items-center gap-2">
                                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0B5CFF] text-[10px] font-semibold text-white">
                                        {getInitials(creatorName)}
                                      </span>
                                      <span className="truncate">{creatorName}</span>
                                    </span>
                                  </td>
                                  <td className="px-4 py-3 text-xs text-[#6B7280]">{asset.type}</td>
                                  <td className="px-4 py-3 text-xs text-[#6B7280]">
                                    {formatRelativeTime(asset.updatedAt || asset.createdAt)}
                                  </td>
                                </tr>
                              ))}
                            </>
                          )}
                        </>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Asset Detail Modal */}
      <Modal
        open={Boolean(editingAsset)}
        onClose={() => setEditingAsset(null)}
        title={editingAsset?.type === 'WHITEBOARD' ? 'Whiteboard Studio' : 'Asset Editor'}
        subtitle={editingAsset ? `${editingAsset.type} • Updated ${formatRelativeTime(editingAsset.updatedAt)}` : ''}
        size={editingAsset?.type === 'WHITEBOARD' ? 'lg' : 'md'}
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={deletingAsset}
              onClick={handleDeleteAsset}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-4 py-2 text-sm font-medium text-[#DC2626] hover:bg-red-50 disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" />
              {deletingAsset ? 'Deleting...' : 'Delete'}
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditingAsset(null)}
                className="min-h-[44px] rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-sm font-medium text-[#374151] hover:bg-[#F7F8FA]"
              >
                Close
              </button>
              <button
                type="button"
                disabled={savingAsset}
                onClick={handleSaveAsset}
                className="min-h-[44px] rounded-lg bg-[#0B5CFF] px-4 py-2 text-sm font-semibold text-white hover:bg-[#094ED4] disabled:opacity-50"
              >
                {savingAsset ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        }
      >
        {editingAsset && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <label htmlFor="hub-edit-title" className="block text-xs font-semibold uppercase text-[#6B7280]">
                  Title
                </label>
                <input
                  id="hub-edit-title"
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="mt-1 h-11 w-full rounded-lg border border-[#E5E7EB] px-3 text-sm font-medium text-[#111827] focus:border-[#0B5CFF] focus:outline-none"
                />
              </div>
              <span className="mt-5 rounded-full bg-[#E6F0FF] px-3 py-1 text-xs font-semibold text-[#0B5CFF]">
                {editingAsset.type}
              </span>
            </div>

            {editingAsset.type === 'WHITEBOARD' ? (
              <WhiteboardCanvas
                initialJson={editingAsset.contentJson}
                onChange={(serialized) => setEditContentJson(serialized)}
              />
            ) : (
              <>
                <div>
                  <label htmlFor="hub-edit-content" className="block text-xs font-semibold uppercase text-[#6B7280]">
                    Content
                  </label>
                  <textarea
                    id="hub-edit-content"
                    rows={8}
                    value={editContentJson}
                    onChange={(e) => setEditContentJson(e.target.value)}
                    placeholder="Write your notes or structured content here..."
                    className="mt-1 w-full rounded-xl border border-[#E5E7EB] p-3 text-sm text-[#111827] focus:border-[#0B5CFF] focus:outline-none"
                  />
                </div>
                {editingAsset.type === 'CLIP' && (
                  <div>
                    <label htmlFor="hub-edit-url" className="block text-xs font-semibold uppercase text-[#6B7280]">
                      Clip URL
                    </label>
                    <input
                      id="hub-edit-url"
                      type="url"
                      value={editFileUrl}
                      onChange={(e) => setEditFileUrl(e.target.value)}
                      placeholder="https://..."
                      className="mt-1 h-11 w-full rounded-lg border border-[#E5E7EB] px-3 text-sm text-[#111827] focus:border-[#0B5CFF] focus:outline-none"
                    />
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
