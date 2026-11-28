import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Plus, Search } from 'lucide-react';
import { cleanCatalogLabel, normalizeCatalogKey } from '../lib/catalog';

export interface ComboboxOption {
  id: string;
  label: string;
  sublabel?: string;
  badge?: string;
}

interface SearchableComboboxProps {
  value: string;
  options: ComboboxOption[];
  onSelect: (option: ComboboxOption) => void;
  onCreateNew?: (cleanLabel: string) => void | Promise<void>;
  createNewLabel?: (typed: string) => string;
  placeholder?: string;
  emptyText?: string;
  disabled?: boolean;
  required?: boolean;
  inputClassName?: string;
  ariaLabel?: string;
}

export function SearchableCombobox({
  value,
  options,
  onSelect,
  onCreateNew,
  createNewLabel,
  placeholder = 'Ketik untuk mencari...',
  emptyText = 'Tidak ada data yang cocok.',
  disabled = false,
  required = false,
  inputClassName = '',
  ariaLabel,
}: SearchableComboboxProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const [hasTyped, setHasTyped] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 240,
  });

  useEffect(() => {
    if (!isOpen) {
      setQuery(value);
      setHasTyped(false);
    }
  }, [value, isOpen]);

  const updatePosition = () => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const maxMenuHeight = 250;
    const openUpward = spaceBelow < maxMenuHeight && rect.top > spaceBelow;
    setCoords({
      top: openUpward ? Math.max(8, rect.top - Math.min(maxMenuHeight, rect.top - 12)) : rect.bottom + 4,
      left: rect.left,
      width: Math.max(rect.width, 220),
    });
  };

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();

    const handleScrollOrResize = () => updatePosition();
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        containerRef.current?.contains(target) ||
        dropdownRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
      setQuery(value);
      setHasTyped(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isOpen, value]);

  const activeFilterText = hasTyped ? query : '';

  const filteredOptions = useMemo(() => {
    const q = normalizeCatalogKey(activeFilterText);
    if (!q) return options;
    return options.filter((opt) => {
      const hay = `${opt.label} ${opt.sublabel || ''} ${opt.badge || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [options, activeFilterText]);

  const cleanedTyped = cleanCatalogLabel(query);
  const exactExistingMatch = useMemo(() => {
    const qKey = normalizeCatalogKey(query);
    if (!qKey) return null;
    return options.find((opt) => normalizeCatalogKey(opt.label) === qKey) || null;
  }, [options, query]);

  const canCreateNew = Boolean(
    onCreateNew && hasTyped && cleanedTyped.length > 0 && !exactExistingMatch
  );

  useEffect(() => {
    setHighlightIdx(0);
  }, [activeFilterText, filteredOptions.length]);

  const handleChooseOption = (opt: ComboboxOption) => {
    onSelect(opt);
    setQuery(opt.label);
    setHasTyped(false);
    setIsOpen(false);
  };

  const handleTriggerCreate = async () => {
    if (!onCreateNew || !cleanedTyped || exactExistingMatch) return;
    await onCreateNew(cleanedTyped);
    setQuery(cleanedTyped);
    setHasTyped(false);
    setIsOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        setIsOpen(true);
      }
      return;
    }

    const totalItems = filteredOptions.length + (canCreateNew ? 1 : 0);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (totalItems > 0) {
        setHighlightIdx((prev) => (prev + 1) % totalItems);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (totalItems > 0) {
        setHighlightIdx((prev) => (prev - 1 + totalItems) % totalItems);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightIdx < filteredOptions.length && filteredOptions[highlightIdx]) {
        handleChooseOption(filteredOptions[highlightIdx]);
      } else if (canCreateNew) {
        handleTriggerCreate();
      } else if (exactExistingMatch) {
        handleChooseOption(exactExistingMatch);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
      setQuery(value);
      setHasTyped(false);
    }
  };

  const dropdownPortal =
    isOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={dropdownRef}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: coords.width,
              zIndex: 9999,
            }}
            className="rounded-lg border border-slate-200 bg-white shadow-xl overflow-hidden text-xs"
          >
            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
              {filteredOptions.length === 0 && !canCreateNew && (
                <div className="px-3 py-3 text-center text-slate-500">{emptyText}</div>
              )}

              {filteredOptions.map((opt, idx) => {
                const isSelected =
                  normalizeCatalogKey(opt.label) === normalizeCatalogKey(value);
                const isHighlighted = idx === highlightIdx;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleChooseOption(opt);
                    }}
                    onMouseEnter={() => setHighlightIdx(idx)}
                    className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isHighlighted
                        ? 'bg-blue-50 text-blue-950'
                        : isSelected
                          ? 'bg-slate-50 text-slate-900'
                          : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium truncate">{opt.label}</p>
                      {opt.sublabel && (
                        <p className="text-[11px] text-slate-500 truncate">{opt.sublabel}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {opt.badge && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono text-slate-600">
                          {opt.badge}
                        </span>
                      )}
                      {isSelected && <Check className="h-3.5 w-3.5 text-blue-700" />}
                    </div>
                  </button>
                );
              })}

              {canCreateNew && (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleTriggerCreate();
                  }}
                  onMouseEnter={() => setHighlightIdx(filteredOptions.length)}
                  className={`w-full px-3 py-2.5 text-left flex items-center gap-1.5 font-semibold text-blue-700 transition-colors cursor-pointer ${
                    highlightIdx === filteredOptions.length
                      ? 'bg-blue-50'
                      : 'bg-blue-50/40 hover:bg-blue-50'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    {createNewLabel
                      ? createNewLabel(cleanedTyped)
                      : `Tambah "${cleanedTyped}"`}
                  </span>
                </button>
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          disabled={disabled}
          required={required}
          aria-label={ariaLabel}
          value={query}
          onFocus={() => {
            if (!disabled) {
              setIsOpen(true);
              setHasTyped(false);
            }
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setHasTyped(true);
            if (!isOpen) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className={`w-full rounded-lg border border-slate-300 bg-white pl-8 pr-7 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none disabled:bg-slate-100 ${inputClassName}`}
        />
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          onMouseDown={(e) => {
            e.preventDefault();
            if (disabled) return;
            if (isOpen) {
              setIsOpen(false);
              setQuery(value);
              setHasTyped(false);
            } else {
              inputRef.current?.focus();
              setIsOpen(true);
              setHasTyped(false);
            }
          }}
          aria-label="Buka daftar pilihan"
          className="absolute right-1.5 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
      </div>
      {dropdownPortal}
    </div>
  );
}
