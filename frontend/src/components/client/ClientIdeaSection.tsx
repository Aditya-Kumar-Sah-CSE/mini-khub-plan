import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ExternalLink,
  ImagePlus,
  Link2,
  Maximize2,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import { apiClient, resolveAssetUrl } from '../../services/apiClient';
import type {
  FeatureTemplateSummary,
  IdeaImage,
  ProjectIdea,
} from '../../types/buildflow';
import { extractErrorMessage, formatCurrency, formatShortDate } from '../../utils/format';

interface DraftNote {
  localId: string;
  id?: number | null;
  title: string;
  description: string;
  createdAt?: string;
}

interface DraftLink {
  localId: string;
  id?: number | null;
  title: string;
  url: string;
  description: string;
}

interface ClientIdeaSectionProps {
  token: string;
  initialIdea?: ProjectIdea | null;
  currentCategory: string;
  currentTemplateName?: string | null;
  currency: string;
  showPrices: boolean;
  onUpdated: (updated: ProjectIdea, categoryChanged: boolean) => void;
  onNotify: (msg: string) => void;
}

export const ClientIdeaSection: React.FC<ClientIdeaSectionProps> = ({
  token,
  initialIdea,
  currentCategory,
  currentTemplateName,
  currency,
  showPrices,
  onUpdated,
  onNotify,
}) => {
  const [overallIdea, setOverallIdea] = useState(initialIdea?.overall_idea ?? '');
  const [templates, setTemplates] = useState<FeatureTemplateSummary[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(true);
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false);
  const [categorySearch, setCategorySearch] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | null>(
    initialIdea?.template_id ?? null
  );
  const [selectedCategoryLabel, setSelectedCategoryLabel] = useState<string>(
    initialIdea?.category || currentTemplateName || currentCategory || 'Select Category'
  );
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    apiClient
      .getTemplates()
      .then((list) => {
        if (!active) return;
        setTemplates(list);
        if (!initialIdea?.template_id) {
          const matchTarget = (currentTemplateName || currentCategory || '').toLowerCase();
          const matched = list.find((t) => t.category.toLowerCase() === matchTarget);
          if (matched) {
            setSelectedTemplateId(matched.id);
            setSelectedCategoryLabel(matched.category);
          }
        }
      })
      .catch(() => {
        // Non-blocking: idea editor still works even if template dropdown fails to load
      })
      .finally(() => {
        if (active) setTemplatesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialIdea?.template_id, currentCategory, currentTemplateName]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setCategoryDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const filteredTemplates = useMemo(() => {
    const term = categorySearch.trim().toLowerCase();
    if (!term) return templates;
    return templates.filter(
      (t) =>
        t.category.toLowerCase().includes(term) ||
        t.name.toLowerCase().includes(term) ||
        (t.description ?? '').toLowerCase().includes(term)
    );
  }, [templates, categorySearch]);
  const [notes, setNotes] = useState<DraftNote[]>(() =>
    (initialIdea?.notes ?? []).map((n) => ({
      localId: `note_${n.id}`,
      id: n.id,
      title: n.title,
      description: n.description,
      createdAt: n.created_at,
    }))
  );
  const [links, setLinks] = useState<DraftLink[]>(() =>
    (initialIdea?.links ?? []).map((l) => ({
      localId: `link_${l.id}`,
      id: l.id,
      title: l.title,
      url: l.url,
      description: l.description ?? '',
    }))
  );
  const [images, setImages] = useState<IdeaImage[]>(() => initialIdea?.images ?? []);

  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingLinkId, setEditingLinkId] = useState<string | null>(null);
  const [newNoteTitle, setNewNoteTitle] = useState('');
  const [newNoteDesc, setNewNoteDesc] = useState('');
  const [showAddNote, setShowAddNote] = useState(false);

  const [newLinkTitle, setNewLinkTitle] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [newLinkDesc, setNewLinkDesc] = useState('');
  const [showAddLink, setShowAddLink] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [replacingId, setReplacingId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<IdeaImage | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const pendingReplaceIdRef = useRef<number | null>(null);

  const isValidUrl = (raw: string): boolean => {
    const trimmed = raw.trim();
    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) return false;
    try {
      new URL(trimmed);
      return true;
    } catch {
      return false;
    }
  };

  const handleAddNote = () => {
    if (!newNoteTitle.trim()) {
      setError('Note title is required.');
      return;
    }
    setError(null);
    setNotes((prev) => [
      ...prev,
      {
        localId: `new_note_${Date.now()}`,
        id: null,
        title: newNoteTitle.trim(),
        description: newNoteDesc.trim(),
        createdAt: new Date().toISOString(),
      },
    ]);
    setNewNoteTitle('');
    setNewNoteDesc('');
    setShowAddNote(false);
  };

  const handleAddLink = () => {
    if (!newLinkTitle.trim()) {
      setError('Link title is required.');
      return;
    }
    if (!isValidUrl(newLinkUrl)) {
      setError('Please enter a valid URL starting with http:// or https://');
      return;
    }
    setError(null);
    setLinks((prev) => [
      ...prev,
      {
        localId: `new_link_${Date.now()}`,
        id: null,
        title: newLinkTitle.trim(),
        url: newLinkUrl.trim(),
        description: newLinkDesc.trim(),
      },
    ]);
    setNewLinkTitle('');
    setNewLinkUrl('');
    setNewLinkDesc('');
    setShowAddLink(false);
  };

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (fileList.length === 0) return;

    const allowed = ['image/png', 'image/jpeg', 'image/webp'];
    const invalid = fileList.find(
      (f) => !allowed.includes(f.type) && !/\.(png|jpe?g|webp)$/i.test(f.name)
    );
    if (invalid) {
      setError(`Unsupported format for "${invalid.name}". Use PNG, JPG, JPEG, or WEBP.`);
      return;
    }

    setUploading(true);
    setError(null);
    try {
      const uploaded = await apiClient.uploadClientIdeaImages(token, fileList);
      setImages((prev) => [...prev, ...uploaded]);
      onNotify(`Uploaded ${uploaded.length} design screenshot${uploaded.length !== 1 ? 's' : ''}.`);
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to upload screenshots.'));
    } finally {
      setUploading(false);
    }
  };

  const handleReplaceTrigger = (imageId: number) => {
    pendingReplaceIdRef.current = imageId;
    replaceInputRef.current?.click();
  };

  const handleReplaceFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = pendingReplaceIdRef.current;
    e.target.value = '';
    if (!file || !targetId) return;

    setReplacingId(targetId);
    setError(null);
    try {
      const updated = await apiClient.replaceClientIdeaImage(token, targetId, file);
      setImages((prev) => prev.map((img) => (img.id === targetId ? updated : img)));
      onNotify('Screenshot replaced.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to replace screenshot.'));
    } finally {
      setReplacingId(null);
      pendingReplaceIdRef.current = null;
    }
  };

  const handleDeleteImage = async (imageId: number) => {
    setError(null);
    try {
      await apiClient.deleteClientIdeaImage(token, imageId);
      setImages((prev) => prev.filter((img) => img.id !== imageId));
      onNotify('Reference image removed.');
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to remove image.'));
    }
  };

  const handleSaveChanges = async () => {
    for (const l of links) {
      if (!l.title.trim()) {
        setError('Every reference link must have a title.');
        return;
      }
      if (!isValidUrl(l.url)) {
        setError(`Invalid URL "${l.url}". Must start with http:// or https://`);
        return;
      }
    }
    for (const n of notes) {
      if (!n.title.trim()) {
        setError('Every note must have a title.');
        return;
      }
    }

    setSaving(true);
    setError(null);
    const prevTemplateId = initialIdea?.template_id ?? null;
    const prevCategory = initialIdea?.category ?? currentCategory;
    try {
      const saved = await apiClient.saveClientIdea(token, {
        overall_idea: overallIdea,
        template_id: selectedTemplateId,
        notes: notes.map((n) => ({
          id: n.id ?? undefined,
          title: n.title.trim(),
          description: n.description.trim(),
        })),
        links: links.map((l) => ({
          id: l.id ?? undefined,
          title: l.title.trim(),
          url: l.url.trim(),
          description: l.description.trim() || null,
        })),
        images: images.map((img, idx) => ({
          id: img.id,
          title: img.title.trim() || 'Design Reference',
          description: img.description?.trim() || null,
          sort_order: idx,
        })),
      });
      setOverallIdea(saved.overall_idea);
      setNotes(
        saved.notes.map((n) => ({
          localId: `note_${n.id}`,
          id: n.id,
          title: n.title,
          description: n.description,
          createdAt: n.created_at,
        }))
      );
      setLinks(
        saved.links.map((l) => ({
          localId: `link_${l.id}`,
          id: l.id,
          title: l.title,
          url: l.url,
          description: l.description ?? '',
        }))
      );
      setImages(saved.images);
      setEditingNoteId(null);
      setEditingLinkId(null);
      const categoryChanged =
        (saved.template_id ?? null) !== prevTemplateId ||
        (saved.category ?? prevCategory) !== prevCategory;
      onUpdated(saved, categoryChanged);
      onNotify(
        categoryChanged
          ? `Saved idea and switched catalog to ${saved.category}.`
          : 'Your project idea and references have been saved.'
      );
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to save project idea.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-label="Project Idea"
      className="bg-surface-container-lowest border border-outline-variant rounded-lg shadow-sm p-gutter-md sm:p-gutter-xl flex flex-col gap-gutter-lg sm:gap-gutter-xl"
    >
      <header className="flex flex-wrap items-center justify-between gap-gutter-md border-b border-outline-variant pb-gutter-md">
        <div>
          <h2 className="font-title text-title-lg text-on-surface">Project Idea</h2>
          <p className="text-body-sm text-on-surface-variant mt-0.5">
            Describe your vision, share notes, design links, and UI screenshots for the developer.
          </p>
        </div>
        {initialIdea?.updated_at && (
          <span className="font-label text-label-sm text-on-surface-variant tabular-nums">
            Last updated {formatShortDate(initialIdea.updated_at)}
          </span>
        )}
      </header>

      {error && (
        <div
          role="alert"
          className="px-gutter-md py-gutter-sm rounded border border-error/40 bg-error-container/50 text-on-error-container text-body-sm"
        >
          {error}
        </div>
      )}

      {/* Application Category (Feature Template) Searchable Selector */}
      <div ref={dropdownRef} className="relative flex flex-col gap-1.5">
        <span className="font-title text-title-sm text-on-surface">
          Application Category (Feature Template)
        </span>
        <button
          type="button"
          aria-label="Application Category (Feature Template)"
          onClick={() => setCategoryDropdownOpen((prev) => !prev)}
          className={`w-full px-gutter-md py-gutter-sm rounded-lg border bg-surface text-body-md text-on-surface flex items-center justify-between gap-gutter-sm transition-colors ${
            categoryDropdownOpen ? 'border-secondary ring-2 ring-secondary/15' : 'border-outline-variant hover:border-secondary'
          }`}
        >
          <span className="truncate">
            {templatesLoading ? 'Loading categories...' : selectedCategoryLabel}
          </span>
          <ChevronDown className="w-4 h-4 text-on-surface-variant shrink-0" aria-hidden="true" />
        </button>

        {categoryDropdownOpen && (
          <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-surface-container-lowest border border-outline-variant rounded-xl shadow-lg overflow-hidden">
            <div className="p-gutter-sm border-b border-outline-variant relative">
              <Search
                className="w-4 h-4 text-on-surface-variant absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                autoFocus
                value={categorySearch}
                onChange={(e) => setCategorySearch(e.target.value)}
                placeholder={`Search ${templates.length || 13} categories...`}
                className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-secondary bg-surface text-body-sm focus:outline-none"
              />
            </div>
            <ul className="max-h-72 overflow-y-auto divide-y divide-outline-variant/60">
              {filteredTemplates.map((tpl) => {
                const isSelected = selectedTemplateId === tpl.id;
                return (
                  <li key={tpl.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTemplateId(tpl.id);
                        setSelectedCategoryLabel(tpl.category);
                        setCategoryDropdownOpen(false);
                        setCategorySearch('');
                      }}
                      className={`w-full text-left px-gutter-md py-gutter-sm hover:bg-surface-container-low transition-colors ${
                        isSelected ? 'bg-surface-container/60' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-gutter-sm">
                        <span className="font-title text-title-sm text-on-surface">
                          {tpl.category}
                        </span>
                        <span className="font-label text-label-sm text-secondary tabular-nums shrink-0">
                          {tpl.feature_count} features
                        </span>
                      </div>
                      <p className="text-body-sm text-on-surface-variant truncate mt-0.5 tabular-nums">
                        {tpl.feature_count > 0
                          ? `${tpl.group_count} groups · ~${tpl.estimated_days_total}d${
                              showPrices
                                ? ` · Default ${formatCurrency(tpl.default_total, currency)}`
                                : ''
                            }`
                          : 'Blank canvas for unlimited custom groups'}
                      </p>
                    </button>
                  </li>
                );
              })}
              {filteredTemplates.length === 0 && (
                <li className="px-gutter-md py-gutter-md text-body-sm text-on-surface-variant text-center">
                  No matching categories found.
                </li>
              )}
            </ul>
          </div>
        )}
      </div>

      {/* A. Overall Project Idea (editable, NO delete option) */}
      <div className="flex flex-col gap-gutter-xs">
        <label
          htmlFor="overall-project-idea"
          className="font-title text-title-sm text-on-surface"
        >
          Overall Project Idea
        </label>
        <p className="text-body-sm text-on-surface-variant">
          Explain what application you want, the problem it solves, who will use it, expected features, and business goals.
        </p>
        <textarea
          id="overall-project-idea"
          rows={6}
          value={overallIdea}
          onChange={(e) => setOverallIdea(e.target.value)}
          placeholder="Example: I want an e-commerce store for handmade products where customers can browse categories, pay via UPI/card, and track deliveries..."
          className="w-full px-gutter-md py-gutter-md rounded-lg border border-outline-variant bg-surface text-body-md text-on-surface focus:border-secondary focus:outline-none resize-y"
        />
      </div>

      {/* B. Additional Notes */}
      <div className="flex flex-col gap-gutter-md pt-gutter-lg border-t border-outline-variant">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div className="flex items-center gap-gutter-sm">
            <StickyNote className="w-4 h-4 text-secondary" aria-hidden="true" />
            <h3 className="font-title text-title-sm text-on-surface">Additional Notes</h3>
          </div>
          <button
            type="button"
            onClick={() => setShowAddNote((prev) => !prev)}
            className="inline-flex items-center gap-1 px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm text-on-surface hover:bg-surface-container-low"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Add Note
          </button>
        </div>

        {showAddNote && (
          <div className="p-gutter-md rounded-lg border border-secondary/40 bg-surface-container-low/50 flex flex-col gap-gutter-sm">
            <input
              type="text"
              placeholder="Note title (e.g., Target Audience)"
              value={newNoteTitle}
              onChange={(e) => setNewNoteTitle(e.target.value)}
              className="px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm"
            />
            <textarea
              rows={2}
              placeholder="Write details..."
              value={newNoteDesc}
              onChange={(e) => setNewNoteDesc(e.target.value)}
              className="px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm"
            />
            <div className="flex justify-end gap-gutter-sm">
              <button
                type="button"
                onClick={() => setShowAddNote(false)}
                className="px-gutter-md py-1 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAddNote}
                className="px-gutter-md py-1 rounded bg-primary text-on-primary font-label text-label-sm"
              >
                Add Note
              </button>
            </div>
          </div>
        )}

        {notes.length === 0 ? (
          <p className="text-body-sm text-on-surface-variant">
            No additional notes added yet.
          </p>
        ) : (
          <div className="flex flex-col gap-gutter-sm">
            {notes.map((note) => {
              const isEditing = editingNoteId === note.localId;
              return (
                <div
                  key={note.localId}
                  className="p-gutter-md rounded-lg border border-outline-variant bg-surface/60 flex flex-col gap-gutter-xs"
                >
                  {isEditing ? (
                    <>
                      <input
                        type="text"
                        aria-label="Edit note title"
                        value={note.title}
                        onChange={(e) =>
                          setNotes((prev) =>
                            prev.map((n) =>
                              n.localId === note.localId ? { ...n, title: e.target.value } : n
                            )
                          )
                        }
                        className="px-gutter-sm py-1 rounded border border-secondary/60 bg-surface-container-lowest text-body-sm"
                      />
                      <textarea
                        rows={2}
                        aria-label="Edit note description"
                        value={note.description}
                        onChange={(e) =>
                          setNotes((prev) =>
                            prev.map((n) =>
                              n.localId === note.localId
                                ? { ...n, description: e.target.value }
                                : n
                            )
                          )
                        }
                        className="px-gutter-sm py-1 rounded border border-secondary/60 bg-surface-container-lowest text-body-sm"
                      />
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => setEditingNoteId(null)}
                          className="px-gutter-sm py-1 rounded bg-surface-container text-primary font-label text-label-sm"
                        >
                          Done
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="flex items-start justify-between gap-gutter-sm">
                      <div className="min-w-0">
                        <p className="font-title text-title-sm text-on-surface">{note.title}</p>
                        {note.description && (
                          <p className="text-body-sm text-on-surface-variant mt-0.5 whitespace-pre-wrap">
                            {note.description}
                          </p>
                        )}
                        {note.createdAt && (
                          <span className="text-label-sm text-on-surface-variant tabular-nums block mt-1">
                            {formatShortDate(note.createdAt)}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        aria-label={`Edit note ${note.title}`}
                        onClick={() => setEditingNoteId(note.localId)}
                        className="p-1 text-on-surface-variant hover:text-on-surface shrink-0"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* C. Multiple Reference Links */}
      <div className="flex flex-col gap-gutter-md pt-gutter-lg border-t border-outline-variant">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div className="flex items-center gap-gutter-sm">
            <Link2 className="w-4 h-4 text-secondary" aria-hidden="true" />
            <h3 className="font-title text-title-sm text-on-surface">Reference Links</h3>
          </div>
          <button
            type="button"
            onClick={() => setShowAddLink((prev) => !prev)}
            className="inline-flex items-center gap-1 px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm text-on-surface hover:bg-surface-container-low"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Add Reference Link
          </button>
        </div>

        {showAddLink && (
          <div className="p-gutter-md rounded-lg border border-secondary/40 bg-surface-container-low/50 grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
            <input
              type="text"
              placeholder="Link Title (e.g., Figma Design)"
              value={newLinkTitle}
              onChange={(e) => setNewLinkTitle(e.target.value)}
              className="px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm"
            />
            <input
              type="url"
              placeholder="https://www.figma.com/..."
              value={newLinkUrl}
              onChange={(e) => setNewLinkUrl(e.target.value)}
              className="px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm"
            />
            <input
              type="text"
              placeholder="Optional description..."
              value={newLinkDesc}
              onChange={(e) => setNewLinkDesc(e.target.value)}
              className="sm:col-span-2 px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest text-body-sm"
            />
            <div className="sm:col-span-2 flex justify-end gap-gutter-sm">
              <button
                type="button"
                onClick={() => setShowAddLink(false)}
                className="px-gutter-md py-1 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAddLink}
                className="px-gutter-md py-1 rounded bg-primary text-on-primary font-label text-label-sm"
              >
                Add Link
              </button>
            </div>
          </div>
        )}

        {links.length === 0 ? (
          <p className="text-body-sm text-on-surface-variant">
            Add Figma, Google Stitch, GitHub, docs, or inspiration links.
          </p>
        ) : (
          <div className="flex flex-col gap-gutter-sm">
            {links.map((link) => {
              const isEditing = editingLinkId === link.localId;
              return (
                <div
                  key={link.localId}
                  className="p-gutter-md rounded-lg border border-outline-variant bg-surface/60"
                >
                  {isEditing ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                      <input
                        type="text"
                        aria-label="Edit link title"
                        value={link.title}
                        onChange={(e) =>
                          setLinks((prev) =>
                            prev.map((l) =>
                              l.localId === link.localId ? { ...l, title: e.target.value } : l
                            )
                          )
                        }
                        className="px-gutter-sm py-1 rounded border border-secondary/60 bg-surface-container-lowest text-body-sm"
                      />
                      <input
                        type="url"
                        aria-label="Edit link URL"
                        value={link.url}
                        onChange={(e) =>
                          setLinks((prev) =>
                            prev.map((l) =>
                              l.localId === link.localId ? { ...l, url: e.target.value } : l
                            )
                          )
                        }
                        className="px-gutter-sm py-1 rounded border border-secondary/60 bg-surface-container-lowest text-body-sm"
                      />
                      <input
                        type="text"
                        aria-label="Edit link description"
                        value={link.description}
                        onChange={(e) =>
                          setLinks((prev) =>
                            prev.map((l) =>
                              l.localId === link.localId
                                ? { ...l, description: e.target.value }
                                : l
                            )
                          )
                        }
                        placeholder="Optional description"
                        className="sm:col-span-2 px-gutter-sm py-1 rounded border border-secondary/60 bg-surface-container-lowest text-body-sm"
                      />
                      <div className="sm:col-span-2 flex justify-end">
                        <button
                          type="button"
                          onClick={() => setEditingLinkId(null)}
                          className="px-gutter-sm py-1 rounded bg-surface-container text-primary font-label text-label-sm"
                        >
                          Done
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-gutter-sm">
                      <div className="min-w-0">
                        <a
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 font-title text-title-sm text-secondary hover:underline"
                        >
                          <span>{link.title}</span>
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        </a>
                        <p className="font-mono text-mono-sm text-on-surface-variant truncate mt-0.5">
                          {link.url}
                        </p>
                        {link.description && (
                          <p className="text-body-sm text-on-surface-variant mt-0.5">
                            {link.description}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-gutter-xs shrink-0">
                        <button
                          type="button"
                          aria-label={`Edit link ${link.title}`}
                          onClick={() => setEditingLinkId(link.localId)}
                          className="p-1 text-on-surface-variant hover:text-on-surface"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove link ${link.title}`}
                          onClick={() =>
                            setLinks((prev) => prev.filter((l) => l.localId !== link.localId))
                          }
                          className="p-1 text-error hover:opacity-80"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* D. Multiple UI Design Screenshots */}
      <div className="flex flex-col gap-gutter-md pt-gutter-lg border-t border-outline-variant">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div>
            <h3 className="font-title text-title-sm text-on-surface">Upload Design References</h3>
            <p className="text-body-sm text-on-surface-variant">
              Upload UI screenshots or wireframes (PNG, JPG, JPEG, WEBP — max 5 MB each).
            </p>
          </div>
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded border border-outline-variant bg-surface-container-lowest font-label text-label-sm text-on-surface hover:bg-surface-container-low"
          >
            <ImagePlus className="w-4 h-4 text-secondary" aria-hidden="true" />
            <span>{uploading ? 'Uploading...' : images.length > 0 ? 'Add More Images' : 'Upload Images'}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
            multiple
            onChange={handleUploadFiles}
            className="hidden"
          />
          <input
            ref={replaceInputRef}
            type="file"
            accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
            onChange={handleReplaceFile}
            className="hidden"
          />
        </div>

        {images.length === 0 ? (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full py-gutter-xl border border-dashed border-outline-variant rounded-lg bg-surface/50 text-body-sm text-on-surface-variant hover:border-secondary transition-colors flex flex-col items-center gap-1.5"
          >
            <ImagePlus className="w-5 h-5 text-secondary" aria-hidden="true" />
            <span>Click to upload one or more UI design screenshots</span>
          </button>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-gutter-md">
            {images.map((img) => (
              <figure
                key={img.id}
                className="border border-outline-variant rounded-lg overflow-hidden bg-surface-container-lowest flex flex-col"
              >
                <div className="relative aspect-video bg-surface-container-low overflow-hidden group">
                  <img
                    src={resolveAssetUrl(img.image_url)}
                    alt={img.title}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    aria-label={`View full image ${img.title}`}
                    onClick={() => setPreviewImage(img)}
                    className="absolute inset-0 bg-primary/0 group-hover:bg-primary/35 flex items-center justify-center transition-colors opacity-0 group-hover:opacity-100"
                  >
                    <span className="px-gutter-md py-1 rounded bg-surface-container-lowest text-on-surface font-label text-label-sm inline-flex items-center gap-1 shadow-sm">
                      <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                      View Full
                    </span>
                  </button>
                </div>
                <figcaption className="p-gutter-sm flex flex-col gap-1.5">
                  <input
                    type="text"
                    aria-label={`Title for image ${img.id}`}
                    value={img.title}
                    onChange={(e) =>
                      setImages((prev) =>
                        prev.map((row) =>
                          row.id === img.id ? { ...row, title: e.target.value } : row
                        )
                      )
                    }
                    className="px-2 py-1 rounded border border-outline-variant bg-surface text-body-sm font-medium"
                  />
                  <input
                    type="text"
                    aria-label={`Description for image ${img.id}`}
                    placeholder="Optional description..."
                    value={img.description ?? ''}
                    onChange={(e) =>
                      setImages((prev) =>
                        prev.map((row) =>
                          row.id === img.id ? { ...row, description: e.target.value } : row
                        )
                      )
                    }
                    className="px-2 py-1 rounded border border-outline-variant bg-surface text-label-sm"
                  />
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      disabled={replacingId === img.id}
                      onClick={() => handleReplaceTrigger(img.id)}
                      className="inline-flex items-center gap-1 font-label text-label-sm text-secondary hover:underline"
                    >
                      <RefreshCw className="w-3 h-3" aria-hidden="true" />
                      {replacingId === img.id ? 'Replacing...' : 'Replace'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove image ${img.title}`}
                      onClick={() => handleDeleteImage(img.id)}
                      className="inline-flex items-center gap-1 font-label text-label-sm text-error hover:opacity-80"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                      Remove
                    </button>
                  </div>
                </figcaption>
              </figure>
            ))}
          </div>
        )}
      </div>

      {/* E. Single Save Changes Button */}
      <div className="pt-gutter-md border-t border-outline-variant flex items-center justify-end">
        <button
          type="button"
          disabled={saving}
          onClick={handleSaveChanges}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:bg-primary-container disabled:opacity-50"
        >
          <Save className="w-4 h-4" aria-hidden="true" />
          <span>{saving ? 'Saving...' : 'Save Changes'}</span>
        </button>
      </div>

      {/* Full Image Preview Lightbox */}
      {previewImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={previewImage.title}
          onClick={() => setPreviewImage(null)}
          className="fixed inset-0 z-50 bg-primary/80 flex items-center justify-center p-2 sm:p-gutter-lg"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-5xl max-h-[90vh] bg-surface-container-lowest rounded-xl overflow-hidden shadow-lg flex flex-col"
          >
            <div className="px-gutter-lg py-gutter-sm border-b border-outline-variant flex items-center justify-between gap-gutter-md">
              <div>
                <p className="font-title text-title-sm text-on-surface">{previewImage.title}</p>
                {previewImage.description && (
                  <p className="text-body-sm text-on-surface-variant">{previewImage.description}</p>
                )}
              </div>
              <button
                type="button"
                aria-label="Close image preview"
                onClick={() => setPreviewImage(null)}
                className="p-1.5 rounded border border-outline-variant text-on-surface-variant hover:text-on-surface"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="overflow-auto bg-surface p-gutter-md flex items-center justify-center">
              <img
                src={resolveAssetUrl(previewImage.image_url)}
                alt={previewImage.title}
                className="max-h-[75vh] max-w-full object-contain rounded"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

