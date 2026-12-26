import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  Check,
  ChevronLeft,
  Copy,
  Folder,
  FolderPlus,
  Italic,
  List,
  ListOrdered,
  ListTodo,
  MoreHorizontal,
  Pin,
  Search,
  SquarePen,
  Strikethrough,
  Trash2,
  Underline,
  X,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { BottomSheet } from '../components/common/BottomSheet';
import {
  createEmptyBlock,
  createNewNote,
  createNoteId,
  FinancialNote,
  formatNoteEditorTimestamp,
  formatNoteListTimestamp,
  getNoteDisplayTitle,
  getNoteGroupLabel,
  getNotePreview,
  isNoteCompletelyEmpty,
  loadFinancialNotes,
  loadNoteFolders,
  NoteBlock,
  NoteBlockType,
  NoteFolder,
  saveFinancialNotes,
  saveNoteFolders,
  serializeNoteToPlainText,
} from '../utils/financialNotes';

const GROUP_ORDER = [
  'Pinned',
  'Today',
  'Yesterday',
  'Previous 7 Days',
  'Previous 30 Days',
];

function blockTextClass(block: NoteBlock): string {
  const parts: string[] = ['w-full bg-transparent resize-none focus:outline-none leading-relaxed'];
  if (block.type === 'heading') {
    parts.push('text-[21px] font-bold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7]');
  } else if (block.type === 'subheading') {
    parts.push('text-[17px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7]');
  } else {
    parts.push('text-[15px] text-[#1D1D1F] dark:text-[#F5F5F7]');
  }
  if (block.bold && block.type === 'body') parts.push('font-bold');
  if (block.italic) parts.push('italic');
  if (block.underline && block.strike) {
    parts.push('line-through decoration-[#86868B]');
  } else if (block.underline) {
    parts.push('underline underline-offset-2');
  } else if (block.strike) {
    parts.push('line-through decoration-[#86868B]');
  }
  if (block.type === 'checklist' && block.checked) {
    parts.push('line-through text-[#86868B] dark:text-[#8E8E93]');
  }
  return parts.join(' ');
}

function autoResizeTextarea(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

export const FinancialNotesPage: React.FC = () => {
  const { pushToast } = useFinance();

  const [folders, setFolders] = useState<NoteFolder[]>(() => loadNoteFolders());
  const [notes, setNotes] = useState<FinancialNote[]>(() => loadFinancialNotes());
  const [activeFolderId, setActiveFolderId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(() => {
    const initial = loadFinancialNotes();
    if (typeof window !== 'undefined' && window.innerWidth >= 768 && initial.length > 0) {
      const sorted = [...initial].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt.localeCompare(a.updatedAt);
      });
      return sorted[0].id;
    }
    return null;
  });

  // Track mobile master/detail transition explicitly
  const [mobileEditorOpen, setMobileEditorOpen] = useState(false);
  const [activeBlockId, setActiveBlockId] = useState<string | null>(null);
  const [showFormatBar, setShowFormatBar] = useState(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [folderSheetOpen, setFolderSheetOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [folderMoveOpen, setFolderMoveOpen] = useState(false);

  const titleInputRef = useRef<HTMLTextAreaElement | null>(null);
  const blockRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

  // Persist automatically on change
  useEffect(() => {
    saveFinancialNotes(notes);
  }, [notes]);

  useEffect(() => {
    saveNoteFolders(folders);
  }, [folders]);

  const folderMap = useMemo(
    () => new Map(folders.map((f) => [f.id, f.name])),
    [folders]
  );

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notes
      .filter((note) => {
        if (activeFolderId === 'pinned') {
          if (!note.pinned) return false;
        } else if (activeFolderId !== 'all') {
          if (note.folderId !== activeFolderId) return false;
        }
        if (!q) return true;
        if (note.title.toLowerCase().includes(q)) return true;
        return note.blocks.some((b) => b.text.toLowerCase().includes(q));
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt.localeCompare(a.updatedAt);
      });
  }, [notes, activeFolderId, searchQuery]);

  const groupedNotes = useMemo(() => {
    const groups = new Map<string, FinancialNote[]>();
    for (const note of filteredNotes) {
      const key = note.pinned ? 'Pinned' : getNoteGroupLabel(note.updatedAt);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(note);
    }
    const entries = Array.from(groups.entries());
    entries.sort(([a], [b]) => {
      const ia = GROUP_ORDER.indexOf(a);
      const ib = GROUP_ORDER.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return b.localeCompare(a);
    });
    return entries;
  }, [filteredNotes]);

  const selectedNote = useMemo(
    () => notes.find((n) => n.id === selectedNoteId) || null,
    [notes, selectedNoteId]
  );

  // Resize title & block textareas whenever selected note changes
  useEffect(() => {
    if (!selectedNote) return;
    autoResizeTextarea(titleInputRef.current);
    selectedNote.blocks.forEach((b) => {
      autoResizeTextarea(blockRefs.current[b.id] || null);
    });
  }, [selectedNote?.id, mobileEditorOpen]);

  const activeBlock = useMemo(() => {
    if (!selectedNote) return null;
    if (activeBlockId) {
      const found = selectedNote.blocks.find((b) => b.id === activeBlockId);
      if (found) return found;
    }
    return selectedNote.blocks[selectedNote.blocks.length - 1] || null;
  }, [selectedNote, activeBlockId]);

  const updateNote = (noteId: string, updater: (prev: FinancialNote) => FinancialNote) => {
    const now = new Date().toISOString();
    setNotes((prev) =>
      prev.map((n) => {
        if (n.id !== noteId) return n;
        const next = updater(n);
        return { ...next, updatedAt: now };
      })
    );
  };

  const handleCreateNote = () => {
    // Reuse an already-open completely empty note in the current folder if present
    if (selectedNote && isNoteCompletelyEmpty(selectedNote)) {
      setMobileEditorOpen(true);
      window.setTimeout(() => titleInputRef.current?.focus(), 40);
      return;
    }
    const created = createNewNote(activeFolderId);
    setNotes((prev) => [created, ...prev]);
    setSelectedNoteId(created.id);
    setActiveBlockId(created.blocks[0].id);
    setConfirmDeleteId(null);
    setMoreMenuOpen(false);
    setMobileEditorOpen(true);
    window.setTimeout(() => titleInputRef.current?.focus(), 60);
  };

  const handleSelectNote = (note: FinancialNote) => {
    setSelectedNoteId(note.id);
    setActiveBlockId(note.blocks[0]?.id || null);
    setConfirmDeleteId(null);
    setMoreMenuOpen(false);
    setMobileEditorOpen(true);
  };

  const handleDeleteNote = (noteId: string) => {
    const remaining = notes.filter((n) => n.id !== noteId);
    setNotes(remaining);
    setConfirmDeleteId(null);
    setMoreMenuOpen(false);
    if (selectedNoteId === noteId) {
      if (typeof window !== 'undefined' && window.innerWidth >= 768 && remaining.length > 0) {
        const sorted = [...remaining].sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return b.updatedAt.localeCompare(a.updatedAt);
        });
        setSelectedNoteId(sorted[0].id);
      } else {
        setSelectedNoteId(null);
      }
      setMobileEditorOpen(false);
    }
    pushToast('info', 'Note deleted');
  };

  const handleDuplicateNote = (note: FinancialNote) => {
    const now = new Date().toISOString();
    const copy: FinancialNote = {
      ...note,
      id: createNoteId('note'),
      title: note.title ? `${note.title} (Copy)` : 'Copy',
      pinned: false,
      blocks: note.blocks.map((b) => ({ ...b, id: createNoteId('blk') })),
      createdAt: now,
      updatedAt: now,
    };
    setNotes((prev) => [copy, ...prev]);
    setSelectedNoteId(copy.id);
    setMoreMenuOpen(false);
    pushToast('success', 'Note duplicated');
  };

  const handleCopyNoteText = async (note: FinancialNote) => {
    const text = serializeNoteToPlainText(note);
    if (!text) {
      pushToast('info', 'Note is empty');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      pushToast('success', 'Copied to clipboard');
    } catch {
      pushToast('error', 'Unable to copy note');
    }
    setMoreMenuOpen(false);
  };

  const handleTogglePin = (note: FinancialNote) => {
    updateNote(note.id, (n) => ({ ...n, pinned: !n.pinned }));
    setMoreMenuOpen(false);
  };

  const handleMoveToFolder = (noteId: string, folderId: string) => {
    updateNote(noteId, (n) => ({ ...n, folderId }));
    setFolderMoveOpen(false);
    setMoreMenuOpen(false);
  };

  const handleCreateFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newFolderName.trim();
    if (!name) return;
    const newFolder: NoteFolder = {
      id: createNoteId('fld'),
      name,
    };
    setFolders((prev) => [...prev, newFolder]);
    setNewFolderName('');
    setActiveFolderId(newFolder.id);
    setFolderSheetOpen(false);
  };

  const handleDeleteFolder = (folderId: string) => {
    const target = folders.find((f) => f.id === folderId);
    if (!target || target.isDefault) return;
    setNotes((prev) =>
      prev.map((n) => (n.folderId === folderId ? { ...n, folderId: 'notes' } : n))
    );
    setFolders((prev) => prev.filter((f) => f.id !== folderId));
    if (activeFolderId === folderId) setActiveFolderId('all');
  };

  const focusBlock = (blockId: string, toEnd = false) => {
    window.setTimeout(() => {
      const el = blockRefs.current[blockId];
      if (!el) return;
      el.focus();
      if (toEnd) {
        const len = el.value.length;
        el.setSelectionRange(len, len);
      }
    }, 10);
  };

  const handleUpdateBlock = (blockId: string, patch: Partial<NoteBlock>) => {
    if (!selectedNote) return;
    updateNote(selectedNote.id, (n) => ({
      ...n,
      blocks: n.blocks.map((b) => (b.id === blockId ? { ...b, ...patch } : b)),
    }));
  };

  const handleBlockKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    block: NoteBlock,
    idx: number
  ) => {
    if (!selectedNote) return;

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      // If pressing Enter on an empty list/checklist item, turn it into normal body
      if (
        !block.text.trim() &&
        (block.type === 'checklist' || block.type === 'bullet' || block.type === 'numbered')
      ) {
        handleUpdateBlock(block.id, { type: 'body', checked: undefined });
        return;
      }

      const nextType: NoteBlockType =
        block.type === 'checklist' || block.type === 'bullet' || block.type === 'numbered'
          ? block.type
          : 'body';
      const newBlock = createEmptyBlock(nextType, '');
      updateNote(selectedNote.id, (n) => {
        const copy = [...n.blocks];
        copy.splice(idx + 1, 0, newBlock);
        return { ...n, blocks: copy };
      });
      setActiveBlockId(newBlock.id);
      focusBlock(newBlock.id);
    } else if (e.key === 'Backspace' && !block.text) {
      if (
        block.type === 'checklist' ||
        block.type === 'bullet' ||
        block.type === 'numbered'
      ) {
        e.preventDefault();
        handleUpdateBlock(block.id, { type: 'body', checked: undefined });
        return;
      }
      if (selectedNote.blocks.length > 1) {
        e.preventDefault();
        const prevBlock = selectedNote.blocks[idx - 1];
        updateNote(selectedNote.id, (n) => ({
          ...n,
          blocks: n.blocks.filter((b) => b.id !== block.id),
        }));
        if (prevBlock) {
          setActiveBlockId(prevBlock.id);
          focusBlock(prevBlock.id, true);
        }
      } else if (idx === 0) {
        e.preventDefault();
        titleInputRef.current?.focus();
      }
    } else if (e.key === 'ArrowUp' && e.currentTarget.selectionStart === 0) {
      if (idx === 0) {
        e.preventDefault();
        titleInputRef.current?.focus();
      } else {
        const prevBlock = selectedNote.blocks[idx - 1];
        if (prevBlock) {
          e.preventDefault();
          setActiveBlockId(prevBlock.id);
          focusBlock(prevBlock.id, true);
        }
      }
    } else if (
      e.key === 'ArrowDown' &&
      e.currentTarget.selectionEnd === e.currentTarget.value.length
    ) {
      const nextBlock = selectedNote.blocks[idx + 1];
      if (nextBlock) {
        e.preventDefault();
        setActiveBlockId(nextBlock.id);
        focusBlock(nextBlock.id);
      }
    }
  };

  const applyBlockType = (type: NoteBlockType) => {
    if (!selectedNote) return;
    const target = activeBlock || selectedNote.blocks[selectedNote.blocks.length - 1];
    if (!target) {
      const nb = createEmptyBlock(type, '');
      updateNote(selectedNote.id, (n) => ({ ...n, blocks: [nb] }));
      setActiveBlockId(nb.id);
      focusBlock(nb.id);
      return;
    }
    const nextType: NoteBlockType =
      target.type === type && type !== 'body' ? 'body' : type;
    handleUpdateBlock(target.id, {
      type: nextType,
      checked: nextType === 'checklist' ? Boolean(target.checked) : undefined,
    });
    focusBlock(target.id, true);
  };

  const toggleBlockFormat = (key: 'bold' | 'italic' | 'underline' | 'strike') => {
    if (!selectedNote || !activeBlock) return;
    handleUpdateBlock(activeBlock.id, { [key]: !activeBlock[key] });
    focusBlock(activeBlock.id, true);
  };

  // Precompute numbered list counters
  const blockNumbers = useMemo(() => {
    const map: Record<string, number> = {};
    if (!selectedNote) return map;
    let counter = 0;
    for (const b of selectedNote.blocks) {
      if (b.type === 'numbered') {
        counter += 1;
        map[b.id] = counter;
      } else {
        counter = 0;
      }
    }
    return map;
  }, [selectedNote]);

  const activeFolderLabel =
    activeFolderId === 'all'
      ? 'All Notes'
      : activeFolderId === 'pinned'
      ? 'Pinned'
      : folderMap.get(activeFolderId) || 'Notes';

  const noteCountLabel =
    filteredNotes.length === 1 ? '1 Note' : `${filteredNotes.length} Notes`;

  const pinnedCount = notes.filter((n) => n.pinned).length;

  return (
    <>
      <div className="flex flex-1 w-full min-h-[calc(100vh-8.5rem)] lg:min-h-[calc(100vh-3.5rem)]">
        {/* LEFT PANE — Apple Notes List (hidden on mobile when editing a note) */}
        <section
          className={`${
            mobileEditorOpen ? 'hidden md:flex' : 'flex'
          } flex-col w-full md:w-[300px] lg:w-[320px] shrink-0 md:border-r border-[#E5E5EA]/70 dark:border-white/[0.08] bg-transparent`}
        >
          {/* List Header */}
          <div className="px-4 pt-4 pb-2.5 flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <h2 className="text-[20px] font-bold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                {activeFolderLabel}
              </h2>
              <p className="text-[11px] font-medium text-[#86868B] dark:text-[#8E8E93] tabular-nums">
                {noteCountLabel}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setFolderSheetOpen(true)}
                className="h-9 w-9 rounded-full flex items-center justify-center text-[#C98A00] dark:text-[#FFD60A] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition"
                aria-label="Manage folders"
                title="Folders"
              >
                <FolderPlus className="w-[19px] h-[19px]" strokeWidth={1.9} />
              </button>
              <button
                type="button"
                onClick={handleCreateNote}
                className="h-9 w-9 rounded-full flex items-center justify-center text-[#C98A00] dark:text-[#FFD60A] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition"
                aria-label="New note"
                title="New Note"
              >
                <SquarePen className="w-[19px] h-[19px]" strokeWidth={1.9} />
              </button>
            </div>
          </div>

          {/* Search Bar */}
          <div className="px-4 pb-2.5 shrink-0">
            <div className="relative">
              <Search className="w-4 h-4 text-[#86868B] dark:text-[#8E8E93] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search"
                className="w-full h-9 rounded-[11px] pl-9 pr-8 text-[14px] bg-black/[0.05] dark:bg-white/[0.08] text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] dark:placeholder:text-[#8E8E93] focus:outline-none focus:ring-2 focus:ring-[#D99B00]/35 dark:focus:ring-[#FFD60A]/35"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Folder Filter Pills */}
          <div className="px-4 pb-3 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
            <button
              type="button"
              onClick={() => setActiveFolderId('all')}
              className={`px-2.5 py-1 rounded-full text-[12px] font-medium whitespace-nowrap transition ${
                activeFolderId === 'all'
                  ? 'bg-[#D99B00]/16 dark:bg-[#FFD60A]/20 text-[#9E6D00] dark:text-[#FFD60A]'
                  : 'text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
              }`}
            >
              All
            </button>
            {pinnedCount > 0 && (
              <button
                type="button"
                onClick={() => setActiveFolderId('pinned')}
                className={`px-2.5 py-1 rounded-full text-[12px] font-medium whitespace-nowrap inline-flex items-center gap-1 transition ${
                  activeFolderId === 'pinned'
                    ? 'bg-[#D99B00]/16 dark:bg-[#FFD60A]/20 text-[#9E6D00] dark:text-[#FFD60A]'
                    : 'text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                }`}
              >
                <Pin className="w-3 h-3" />
                Pinned
              </button>
            )}
            {folders.map((folder) => (
              <button
                key={folder.id}
                type="button"
                onClick={() => setActiveFolderId(folder.id)}
                className={`px-2.5 py-1 rounded-full text-[12px] font-medium whitespace-nowrap transition ${
                  activeFolderId === folder.id
                    ? 'bg-[#D99B00]/16 dark:bg-[#FFD60A]/20 text-[#9E6D00] dark:text-[#FFD60A]'
                    : 'text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                }`}
              >
                {folder.name}
              </button>
            ))}
          </div>

          {/* Grouped Notes List */}
          <div className="flex-1 overflow-y-auto px-3 pb-4 space-y-4">
            {groupedNotes.length === 0 ? (
              <div className="py-16 px-4 text-center space-y-3">
                <div className="h-12 w-12 rounded-2xl bg-[#FFCC00]/18 dark:bg-[#FFD60A]/15 text-[#C98A00] dark:text-[#FFD60A] flex items-center justify-center mx-auto">
                  <SquarePen className="w-6 h-6" strokeWidth={1.7} />
                </div>
                <div className="space-y-1">
                  <p className="text-[15px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                    {searchQuery ? 'No matching notes' : 'No Notes Yet'}
                  </p>
                  <p className="text-[12px] text-[#86868B] dark:text-[#8E8E93]">
                    {searchQuery
                      ? 'Try a different search term.'
                      : 'Capture financial reminders, budgets, goals, and checklists.'}
                  </p>
                </div>
                {!searchQuery && (
                  <button
                    type="button"
                    onClick={handleCreateNote}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[#D99B00] dark:bg-[#FFD60A] text-white dark:text-[#1D1D1F] text-[13px] font-semibold hover:opacity-90 active:scale-[0.98] transition"
                  >
                    <SquarePen className="w-3.5 h-3.5" />
                    <span>New Note</span>
                  </button>
                )}
              </div>
            ) : (
              groupedNotes.map(([groupLabel, groupItems]) => (
                <div key={groupLabel} className="space-y-1.5">
                  <h3 className="px-2 text-[12px] font-bold tracking-tight text-[#6E6E73] dark:text-[#98989D] flex items-center gap-1.5">
                    {groupLabel === 'Pinned' && (
                      <Pin className="w-3 h-3 text-[#C98A00] dark:text-[#FFD60A]" />
                    )}
                    <span>{groupLabel}</span>
                  </h3>
                  <div className="rounded-[14px] bg-white/85 dark:bg-[#2C2C2E]/70 border border-[#E5E5EA]/70 dark:border-white/[0.07] divide-y divide-[#E5E5EA]/70 dark:divide-white/[0.07] overflow-hidden">
                    {groupItems.map((note) => {
                      const active = selectedNoteId === note.id;
                      const folderName = folderMap.get(note.folderId) || 'Notes';
                      return (
                        <button
                          key={note.id}
                          type="button"
                          onClick={() => handleSelectNote(note)}
                          className={`w-full px-3.5 py-2.5 text-left transition ${
                            active
                              ? 'bg-[#FFCC00]/26 dark:bg-[#FFD60A]/20'
                              : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 min-w-0">
                            <p className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                              {getNoteDisplayTitle(note)}
                            </p>
                            {note.pinned && (
                              <Pin className="w-3 h-3 text-[#C98A00] dark:text-[#FFD60A] shrink-0" />
                            )}
                          </div>
                          <p className="text-[12px] text-[#6E6E73] dark:text-[#98989D] truncate mt-0.5 tabular-nums">
                            <span className="font-medium text-[#1D1D1F]/70 dark:text-[#F5F5F7]/70 mr-1.5">
                              {formatNoteListTimestamp(note.updatedAt)}
                            </span>
                            {getNotePreview(note)}
                          </p>
                          <p className="text-[11px] text-[#86868B] dark:text-[#8E8E93] flex items-center gap-1 mt-1 truncate">
                            <Folder className="w-3 h-3 shrink-0" />
                            <span className="truncate">{folderName}</span>
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* RIGHT PANE — Apple Notes Editor */}
        <section
          className={`${
            mobileEditorOpen ? 'flex' : 'hidden md:flex'
          } flex-col flex-1 min-w-0 bg-white/55 dark:bg-transparent`}
        >
          {selectedNote ? (
            <>
              {/* Editor Top Toolbar */}
              <div className="px-3 sm:px-5 h-12 border-b border-[#E5E5EA]/70 dark:border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileEditorOpen(false)}
                    className="md:hidden inline-flex items-center gap-0.5 text-[15px] font-medium text-[#C98A00] dark:text-[#FFD60A] pr-1"
                  >
                    <ChevronLeft className="w-5 h-5 -ml-1" />
                    <span>Notes</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFolderMoveOpen(true)}
                    className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-medium text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.07] transition truncate max-w-[160px]"
                    title="Move to folder"
                  >
                    <Folder className="w-3.5 h-3.5 shrink-0 text-[#C98A00] dark:text-[#FFD60A]" />
                    <span className="truncate">
                      {folderMap.get(selectedNote.folderId) || 'Notes'}
                    </span>
                  </button>
                </div>

                <div className="flex items-center gap-0.5 sm:gap-1 shrink-0 relative">
                  <button
                    type="button"
                    onClick={() => handleTogglePin(selectedNote)}
                    className={`h-8 w-8 rounded-full flex items-center justify-center transition ${
                      selectedNote.pinned
                        ? 'text-[#C98A00] dark:text-[#FFD60A] bg-[#FFCC00]/16 dark:bg-[#FFD60A]/16'
                        : 'text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                    }`}
                    title={selectedNote.pinned ? 'Unpin note' : 'Pin note'}
                    aria-label={selectedNote.pinned ? 'Unpin note' : 'Pin note'}
                  >
                    <Pin className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => applyBlockType('checklist')}
                    className="h-8 w-8 rounded-full flex items-center justify-center text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition"
                    title="Checklist"
                    aria-label="Toggle checklist"
                  >
                    <ListTodo className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowFormatBar((s) => !s)}
                    className={`h-8 px-2 rounded-full text-[13px] font-serif font-semibold transition ${
                      showFormatBar
                        ? 'text-[#C98A00] dark:text-[#FFD60A] bg-[#FFCC00]/16 dark:bg-[#FFD60A]/16'
                        : 'text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                    }`}
                    title="Format text"
                    aria-label="Toggle formatting bar"
                  >
                    Aa
                  </button>

                  <button
                    type="button"
                    onClick={() => setMoreMenuOpen((v) => !v)}
                    className="h-8 w-8 rounded-full flex items-center justify-center text-[#C98A00] dark:text-[#FFD60A] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition"
                    aria-label="Note options"
                  >
                    <MoreHorizontal className="w-[18px] h-[18px]" />
                  </button>

                  <button
                    type="button"
                    onClick={handleCreateNote}
                    className="hidden md:flex h-8 w-8 rounded-full items-center justify-center text-[#C98A00] dark:text-[#FFD60A] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition"
                    title="New Note"
                    aria-label="New note"
                  >
                    <SquarePen className="w-4 h-4" />
                  </button>

                  {moreMenuOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-20"
                        onClick={() => setMoreMenuOpen(false)}
                        aria-hidden="true"
                      />
                      <div className="absolute right-0 top-full mt-1.5 w-48 max-w-[calc(100vw-2rem)] rounded-[16px] lg-floating border p-1.5 z-30 space-y-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            setFolderMoveOpen(true);
                          }}
                          className="w-full px-3 py-2 rounded-[10px] text-left text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center gap-2.5 transition"
                        >
                          <Folder className="w-4 h-4 text-[#C98A00] dark:text-[#FFD60A]" />
                          <span>Move to Folder</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyNoteText(selectedNote)}
                          className="w-full px-3 py-2 rounded-[10px] text-left text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center gap-2.5 transition"
                        >
                          <Copy className="w-4 h-4 text-[#6E6E73] dark:text-[#98989D]" />
                          <span>Copy Text</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicateNote(selectedNote)}
                          className="w-full px-3 py-2 rounded-[10px] text-left text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center gap-2.5 transition"
                        >
                          <SquarePen className="w-4 h-4 text-[#6E6E73] dark:text-[#98989D]" />
                          <span>Duplicate Note</span>
                        </button>
                        <div className="my-1 border-t border-[#E5E5EA]/80 dark:border-white/[0.08]" />
                        {confirmDeleteId === selectedNote.id ? (
                          <button
                            type="button"
                            onClick={() => handleDeleteNote(selectedNote.id)}
                            className="w-full px-3 py-2 rounded-[10px] text-left text-[13px] font-semibold text-white bg-[#FF3B30] dark:bg-[#FF453A] flex items-center gap-2.5 transition"
                          >
                            <Trash2 className="w-4 h-4" />
                            <span>Confirm Delete</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(selectedNote.id)}
                            className="w-full px-3 py-2 rounded-[10px] text-left text-[13px] font-medium text-[#FF3B30] dark:text-[#FF453A] hover:bg-[#FF3B30]/10 flex items-center gap-2.5 transition"
                          >
                            <Trash2 className="w-4 h-4" />
                            <span>Delete Note</span>
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* Editor Paper */}
              <div className="flex-1 overflow-y-auto px-5 sm:px-9 py-5 space-y-2">
                <p className="text-center text-[11px] font-medium text-[#86868B] dark:text-[#8E8E93] tabular-nums pb-2 select-none">
                  {formatNoteEditorTimestamp(selectedNote.updatedAt)}
                </p>

                {/* Note Title */}
                <textarea
                  ref={titleInputRef}
                  rows={1}
                  value={selectedNote.title}
                  onChange={(e) => {
                    autoResizeTextarea(e.currentTarget);
                    updateNote(selectedNote.id, (n) => ({ ...n, title: e.target.value }));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      const first = selectedNote.blocks[0];
                      if (first) {
                        setActiveBlockId(first.id);
                        focusBlock(first.id);
                      } else {
                        const nb = createEmptyBlock('body', '');
                        updateNote(selectedNote.id, (n) => ({ ...n, blocks: [nb] }));
                        setActiveBlockId(nb.id);
                        focusBlock(nb.id);
                      }
                    }
                  }}
                  placeholder="Title"
                  className="w-full bg-transparent resize-none focus:outline-none text-[26px] font-bold tracking-tight leading-snug text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#C7C7CC] dark:placeholder:text-[#48484A]"
                />

                {/* Note Body Blocks */}
                <div className="space-y-1.5 pt-1 pb-16">
                  {selectedNote.blocks.map((block, idx) => (
                    <div key={block.id} className="flex items-start gap-2.5">
                      {block.type === 'checklist' && (
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateBlock(block.id, { checked: !block.checked })
                          }
                          aria-label={block.checked ? 'Uncheck item' : 'Check item'}
                          className={`mt-[3px] h-[20px] w-[20px] rounded-full shrink-0 flex items-center justify-center transition ${
                            block.checked
                              ? 'bg-[#D99B00] dark:bg-[#FFD60A] border border-[#D99B00] dark:border-[#FFD60A] text-white dark:text-[#1D1D1F]'
                              : 'border-[1.6px] border-[#C7C7CC] dark:border-[#636366] hover:border-[#D99B00] dark:hover:border-[#FFD60A]'
                          }`}
                        >
                          {block.checked && <Check className="w-3 h-3" strokeWidth={3} />}
                        </button>
                      )}

                      {block.type === 'bullet' && (
                        <span className="mt-[9px] ml-1.5 h-1.5 w-1.5 rounded-full bg-[#1D1D1F] dark:bg-[#F5F5F7] shrink-0" />
                      )}

                      {block.type === 'numbered' && (
                        <span className="mt-[1px] min-w-[18px] text-[15px] font-medium text-[#6E6E73] dark:text-[#98989D] tabular-nums shrink-0 text-right">
                          {blockNumbers[block.id]}.
                        </span>
                      )}

                      <textarea
                        ref={(el) => {
                          blockRefs.current[block.id] = el;
                        }}
                        rows={1}
                        value={block.text}
                        onFocus={() => setActiveBlockId(block.id)}
                        onChange={(e) => {
                          autoResizeTextarea(e.currentTarget);
                          handleUpdateBlock(block.id, { text: e.target.value });
                        }}
                        onKeyDown={(e) => handleBlockKeyDown(e, block, idx)}
                        placeholder={
                          idx === 0 && !selectedNote.title
                            ? 'Start writing...'
                            : block.type === 'checklist'
                            ? 'To-do item'
                            : block.type === 'heading'
                            ? 'Heading'
                            : block.type === 'subheading'
                            ? 'Subheading'
                            : ''
                        }
                        className={`${blockTextClass(block)} placeholder:text-[#C7C7CC] dark:placeholder:text-[#48484A]`}
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Apple Notes "Aa" Formatting Toolbar */}
              {showFormatBar && (
                <div className="px-3 sm:px-5 py-2 border-t border-[#E5E5EA]/80 dark:border-white/[0.08] bg-[#FBFBFD]/90 dark:bg-[#232325]/90 flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0">
                  {(
                    [
                      { id: 'heading', label: 'H' },
                      { id: 'subheading', label: 'Sub' },
                      { id: 'body', label: 'Body' },
                    ] as const
                  ).map((style) => {
                    const isActive = (activeBlock?.type || 'body') === style.id;
                    return (
                      <button
                        key={style.id}
                        type="button"
                        onClick={() => applyBlockType(style.id)}
                        className={`h-8 px-2.5 rounded-[8px] text-[12px] font-semibold shrink-0 transition ${
                          isActive
                            ? 'bg-[#D99B00]/20 dark:bg-[#FFD60A]/22 text-[#9E6D00] dark:text-[#FFD60A]'
                            : 'text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                        }`}
                      >
                        {style.label}
                      </button>
                    );
                  })}

                  <div className="mx-1 h-5 w-px bg-[#E5E5EA] dark:bg-white/[0.12] shrink-0" />

                  <button
                    type="button"
                    onClick={() => toggleBlockFormat('bold')}
                    className={`h-8 w-8 rounded-[8px] flex items-center justify-center shrink-0 transition ${
                      activeBlock?.bold
                        ? 'bg-[#D99B00]/20 dark:bg-[#FFD60A]/22 text-[#9E6D00] dark:text-[#FFD60A]'
                        : 'text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                    }`}
                    title="Bold"
                    aria-label="Bold"
                  >
                    <Bold className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleBlockFormat('italic')}
                    className={`h-8 w-8 rounded-[8px] flex items-center justify-center shrink-0 transition ${
                      activeBlock?.italic
                        ? 'bg-[#D99B00]/20 dark:bg-[#FFD60A]/22 text-[#9E6D00] dark:text-[#FFD60A]'
                        : 'text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                    }`}
                    title="Italic"
                    aria-label="Italic"
                  >
                    <Italic className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleBlockFormat('underline')}
                    className={`h-8 w-8 rounded-[8px] flex items-center justify-center shrink-0 transition ${
                      activeBlock?.underline
                        ? 'bg-[#D99B00]/20 dark:bg-[#FFD60A]/22 text-[#9E6D00] dark:text-[#FFD60A]'
                        : 'text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                    }`}
                    title="Underline"
                    aria-label="Underline"
                  >
                    <Underline className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleBlockFormat('strike')}
                    className={`h-8 w-8 rounded-[8px] flex items-center justify-center shrink-0 transition ${
                      activeBlock?.strike
                        ? 'bg-[#D99B00]/20 dark:bg-[#FFD60A]/22 text-[#9E6D00] dark:text-[#FFD60A]'
                        : 'text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                    }`}
                    title="Strikethrough"
                    aria-label="Strikethrough"
                  >
                    <Strikethrough className="w-4 h-4" />
                  </button>

                  <div className="mx-1 h-5 w-px bg-[#E5E5EA] dark:bg-white/[0.12] shrink-0" />

                  <button
                    type="button"
                    onClick={() => applyBlockType('checklist')}
                    className={`h-8 w-8 rounded-[8px] flex items-center justify-center shrink-0 transition ${
                      activeBlock?.type === 'checklist'
                        ? 'bg-[#D99B00]/20 dark:bg-[#FFD60A]/22 text-[#9E6D00] dark:text-[#FFD60A]'
                        : 'text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                    }`}
                    title="Checklist"
                    aria-label="Checklist"
                  >
                    <ListTodo className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => applyBlockType('bullet')}
                    className={`h-8 w-8 rounded-[8px] flex items-center justify-center shrink-0 transition ${
                      activeBlock?.type === 'bullet'
                        ? 'bg-[#D99B00]/20 dark:bg-[#FFD60A]/22 text-[#9E6D00] dark:text-[#FFD60A]'
                        : 'text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                    }`}
                    title="Bulleted list"
                    aria-label="Bulleted list"
                  >
                    <List className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => applyBlockType('numbered')}
                    className={`h-8 w-8 rounded-[8px] flex items-center justify-center shrink-0 transition ${
                      activeBlock?.type === 'numbered'
                        ? 'bg-[#D99B00]/20 dark:bg-[#FFD60A]/22 text-[#9E6D00] dark:text-[#FFD60A]'
                        : 'text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
                    }`}
                    title="Numbered list"
                    aria-label="Numbered list"
                  >
                    <ListOrdered className="w-4 h-4" />
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center px-6 py-16 space-y-3">
              <div className="h-14 w-14 rounded-2xl bg-[#FFCC00]/16 dark:bg-[#FFD60A]/14 text-[#C98A00] dark:text-[#FFD60A] flex items-center justify-center">
                <SquarePen className="w-7 h-7" strokeWidth={1.6} />
              </div>
              <p className="text-[17px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                {notes.length === 0 ? 'Create your first financial note' : 'Select a note'}
              </p>
              <p className="text-[13px] text-[#86868B] dark:text-[#8E8E93] max-w-xs">
                Keep track of budgets, tax reminders, payment plans, and checklists just like Apple Notes.
              </p>
              <button
                type="button"
                onClick={handleCreateNote}
                className="mt-1 inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[#D99B00] dark:bg-[#FFD60A] text-white dark:text-[#1D1D1F] text-[13px] font-semibold hover:opacity-90 active:scale-[0.98] transition"
              >
                <SquarePen className="w-3.5 h-3.5" />
                <span>New Note</span>
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Folders Management Sheet */}
      <BottomSheet
        open={folderSheetOpen}
        onClose={() => setFolderSheetOpen(false)}
        title="Folders"
        subtitle="Organize your financial notes"
      >
        <div className="space-y-4">
          <form onSubmit={handleCreateFolder} className="flex items-center gap-2">
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="New folder name"
              className="apple-input flex-1"
            />
            <button
              type="submit"
              disabled={!newFolderName.trim()}
              className="h-11 px-4 rounded-full bg-[#D99B00] dark:bg-[#FFD60A] text-white dark:text-[#1D1D1F] text-[13px] font-semibold disabled:opacity-35 shrink-0 transition"
            >
              Add
            </button>
          </form>

          <div className="rounded-[18px] lg-well border divide-y divide-[#E5E5EA]/70 dark:divide-white/[0.08] overflow-hidden">
            {folders.map((folder) => {
              const count = notes.filter((n) => n.folderId === folder.id).length;
              return (
                <div
                  key={folder.id}
                  className="px-4 py-3 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveFolderId(folder.id);
                      setFolderSheetOpen(false);
                    }}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    <Folder className="w-4 h-4 text-[#C98A00] dark:text-[#FFD60A] shrink-0" />
                    <span className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                      {folder.name}
                    </span>
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[12px] text-[#86868B] dark:text-[#8E8E93] tabular-nums">
                      {count}
                    </span>
                    {!folder.isDefault && (
                      <button
                        type="button"
                        onClick={() => handleDeleteFolder(folder.id)}
                        className="apple-btn-icon h-7 w-7 hover:text-[#FF3B30] dark:hover:text-[#FF453A]"
                        aria-label={`Delete ${folder.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </BottomSheet>

      {/* Move Note to Folder Sheet */}
      <BottomSheet
        open={folderMoveOpen && Boolean(selectedNote)}
        onClose={() => setFolderMoveOpen(false)}
        title="Move to Folder"
      >
        <div className="rounded-[18px] lg-well border divide-y divide-[#E5E5EA]/70 dark:divide-white/[0.08] overflow-hidden">
          {folders.map((folder) => {
            const isCurrent = selectedNote?.folderId === folder.id;
            return (
              <button
                key={folder.id}
                type="button"
                onClick={() =>
                  selectedNote && handleMoveToFolder(selectedNote.id, folder.id)
                }
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.05] transition"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Folder className="w-4 h-4 text-[#C98A00] dark:text-[#FFD60A] shrink-0" />
                  <span className="text-[14px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                    {folder.name}
                  </span>
                </span>
                {isCurrent && (
                  <Check className="w-4 h-4 text-[#C98A00] dark:text-[#FFD60A] shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      </BottomSheet>
    </>
  );
};
