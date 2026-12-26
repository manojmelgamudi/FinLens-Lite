export const FINANCIAL_NOTES_STORAGE_KEY = 'finlens_financial_notes_v1';
export const FINANCIAL_NOTE_FOLDERS_STORAGE_KEY = 'finlens_financial_note_folders_v1';

export type NoteBlockType =
  | 'body'
  | 'heading'
  | 'subheading'
  | 'checklist'
  | 'bullet'
  | 'numbered';

export interface NoteBlock {
  id: string;
  type: NoteBlockType;
  text: string;
  checked?: boolean;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
}

export interface FinancialNote {
  id: string;
  title: string;
  blocks: NoteBlock[];
  folderId: string;
  pinned: boolean;
  createdAt: string; // ISO
  updatedAt: string; // ISO
}

export interface NoteFolder {
  id: string;
  name: string;
  isDefault?: boolean;
}

export const DEFAULT_NOTE_FOLDERS: NoteFolder[] = [
  { id: 'notes', name: 'Notes', isDefault: true },
  { id: 'budgets', name: 'Budgets' },
  { id: 'taxes', name: 'Taxes & Bills' },
  { id: 'goals', name: 'Goals' },
];

export function createNoteId(prefix = 'note'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createEmptyBlock(
  type: NoteBlockType = 'body',
  text = ''
): NoteBlock {
  return {
    id: createNoteId('blk'),
    type,
    text,
    ...(type === 'checklist' ? { checked: false } : {}),
  };
}

export function createNewNote(folderId = 'notes'): FinancialNote {
  const now = new Date().toISOString();
  return {
    id: createNoteId('note'),
    title: '',
    blocks: [createEmptyBlock('body', '')],
    folderId: folderId === 'all' || folderId === 'pinned' ? 'notes' : folderId,
    pinned: false,
    createdAt: now,
    updatedAt: now,
  };
}

export function loadNoteFolders(): NoteFolder[] {
  if (typeof window === 'undefined') return DEFAULT_NOTE_FOLDERS;
  try {
    const raw = window.localStorage.getItem(FINANCIAL_NOTE_FOLDERS_STORAGE_KEY);
    if (!raw) return DEFAULT_NOTE_FOLDERS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_NOTE_FOLDERS;
    const hasDefault = parsed.some((f) => f && f.id === 'notes');
    return hasDefault ? parsed : [DEFAULT_NOTE_FOLDERS[0], ...parsed];
  } catch {
    return DEFAULT_NOTE_FOLDERS;
  }
}

export function saveNoteFolders(folders: NoteFolder[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FINANCIAL_NOTE_FOLDERS_STORAGE_KEY, JSON.stringify(folders));
  } catch {
    // ignore storage quota errors silently
  }
}

export function loadFinancialNotes(): FinancialNote[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FINANCIAL_NOTES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((n) => n && typeof n.id === 'string')
      .map((n) => ({
        id: n.id,
        title: typeof n.title === 'string' ? n.title : '',
        blocks:
          Array.isArray(n.blocks) && n.blocks.length > 0
            ? n.blocks
            : [createEmptyBlock('body', '')],
        folderId: typeof n.folderId === 'string' && n.folderId ? n.folderId : 'notes',
        pinned: Boolean(n.pinned),
        createdAt: typeof n.createdAt === 'string' ? n.createdAt : new Date().toISOString(),
        updatedAt: typeof n.updatedAt === 'string' ? n.updatedAt : new Date().toISOString(),
      }));
  } catch {
    return [];
  }
}

export function saveFinancialNotes(notes: FinancialNote[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FINANCIAL_NOTES_STORAGE_KEY, JSON.stringify(notes));
  } catch {
    // ignore storage quota errors silently
  }
}

export function clearFinancialNotesStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(FINANCIAL_NOTES_STORAGE_KEY);
    window.localStorage.removeItem(FINANCIAL_NOTE_FOLDERS_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function getNoteDisplayTitle(note: FinancialNote): string {
  const trimmed = note.title.trim();
  if (trimmed) return trimmed;
  const firstNonEmpty = note.blocks.find((b) => b.text.trim());
  if (firstNonEmpty) return firstNonEmpty.text.trim();
  return 'New Note';
}

export function getNotePreview(note: FinancialNote): string {
  const hasTitle = Boolean(note.title.trim());
  const nonEmpty = note.blocks.filter((b) => b.text.trim());
  const snippetBlock = hasTitle ? nonEmpty[0] : nonEmpty[1];
  if (!snippetBlock) return 'No additional text';
  return snippetBlock.text.trim();
}

export function isNoteCompletelyEmpty(note: FinancialNote): boolean {
  return !note.title.trim() && note.blocks.every((b) => !b.text.trim());
}

export function formatNoteListTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfNoteDay = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfNoteDay) / 86400000);

  if (diffDays <= 0) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) {
    return date.toLocaleDateString([], { weekday: 'long' });
  }
  return date.toLocaleDateString([], { month: 'numeric', day: 'numeric', year: '2-digit' });
}

export function formatNoteEditorTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const datePart = date.toLocaleDateString([], {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  const timePart = date.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${datePart} at ${timePart}`;
}

export function getNoteGroupLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Earlier';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfNoteDay = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfNoteDay) / 86400000);

  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return 'Previous 7 Days';
  if (diffDays < 30) return 'Previous 30 Days';
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString([], { month: 'long' });
  }
  return String(date.getFullYear());
}

export function serializeNoteToPlainText(note: FinancialNote): string {
  const lines: string[] = [];
  if (note.title.trim()) lines.push(note.title.trim());
  let numIdx = 0;
  for (const b of note.blocks) {
    if (b.type === 'numbered') {
      numIdx += 1;
      lines.push(`${numIdx}. ${b.text}`);
    } else {
      numIdx = 0;
      if (b.type === 'checklist') {
        lines.push(`${b.checked ? '[x]' : '[ ]'} ${b.text}`);
      } else if (b.type === 'bullet') {
        lines.push(`• ${b.text}`);
      } else {
        lines.push(b.text);
      }
    }
  }
  return lines.join('\n').trim();
}
