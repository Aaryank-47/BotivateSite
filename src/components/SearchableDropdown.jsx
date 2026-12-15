import React, { useState, useRef, useEffect } from 'react';
import { Search, ChevronDown, Check, Plus } from 'lucide-react';

/**
 * SearchableDropdown Component
 * A custom select component with built-in search functionality.
 * 
 * @param {Array} options - Array of { value, label } objects.
 * @param {any} value - Currently selected value.
 * @param {Function} onChange - Callback function when an option is selected.
 * @param {string} placeholder - Text to show when no value is selected.
 * @param {string} className - Additional CSS classes for the container.
 */
const SearchableDropdown = ({ options, value, onChange, onAdd, creatable = false, placeholder = "Select option...", className = "", height = "h-[34px] md:h-[38px]", buttonClassName }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [openUp, setOpenUp] = useState(false);
  const dropdownRef = useRef(null);

  // Filter options based on search term - label isn't always a string (e.g. a numeric
  // Alignment/Pipe Dia value passed straight through from uploaded data), so coerce it first.
  const filteredOptions = options.filter(opt =>
    String(opt.label ?? '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  // Find the label for the current value
  const selectedOption = options.find(opt => opt.value === value);

  // Determine direction based on space
  useEffect(() => {
    if (isOpen && dropdownRef.current) {
      const rect = dropdownRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      const dropdownHeight = 300; // Estimated max height
      if (spaceBelow < dropdownHeight && rect.top > dropdownHeight) {
        setOpenUp(true);
      } else {
        setOpenUp(false);
      }
    }
  }, [isOpen]);

  // Close dropdown when clicking/touching outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside, true);
    document.addEventListener("touchstart", handleClickOutside, true);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside, true);
      document.removeEventListener("touchstart", handleClickOutside, true);
    };
  }, []);

  const handleToggle = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsOpen(!isOpen);
  };

  return (
    <div className={`relative ${className}`} ref={dropdownRef}>
      {/* Selection Trigger - Using a real button for iPhone compatibility */}
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onKeyDown={(e) => {
          // ↓ on the closed button opens the list (Enter / Space already do, natively)
          if (!isOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            setIsOpen(true);
          }
        }}
        onClick={handleToggle}
        className={`w-full flex justify-between items-center cursor-pointer group ${buttonClassName || `bg-white border border-gray-300 rounded px-2 py-1 hover:border-indigo-500 transition-all ${height} shadow-sm outline-none focus:ring-1 focus:ring-indigo-500/30 active:scale-[0.98]`}`}
      >
        <span className={`text-[13px] md:text-[15px] truncate ${(selectedOption || (creatable && value)) ? 'text-gray-900' : 'text-gray-400'}`}>
          {selectedOption ? selectedOption.label : (creatable && value) ? value : placeholder}
        </span>
        <ChevronDown
          size={14}
          className={`text-gray-400 transition-transform duration-200 group-hover:text-indigo-500 ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {/* Dropdown Menu */}
      {isOpen && (
        <div data-kbd-menu className={`absolute left-0 right-0 ${openUp ? 'bottom-full mb-1' : 'top-full mt-1'} bg-white border border-gray-200 rounded shadow-2xl z-[150] overflow-hidden animate-in fade-in zoom-in-95 duration-100 min-w-[180px]`}>
          {/* Search Box */}
          <div className="p-1.5 border-b border-gray-100 bg-gray-50 flex gap-1.5 items-center">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-[7px] text-gray-400" size={10} />
              <input
                autoFocus
                type="text"
                placeholder="Filter..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                className="w-full bg-white border border-gray-200 rounded pl-7 pr-2 py-1 text-[13px] md:text-[15px] focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/20 shadow-inner"
              />
            </div>
          </div>

          {/* Options List */}
          <div className="max-h-52 overflow-y-auto py-1 scrollbar-hide">
            {filteredOptions.length > 0 ? (
              filteredOptions.map((opt) => (
                <div
                  key={opt.value}
                  data-kbd-option
                  onClick={(e) => {
                    e.stopPropagation();
                    onChange(opt.value);
                    setIsOpen(false);
                    setSearchTerm("");
                  }}
                  className={`px-3 py-1.5 text-[13px] md:text-[15px] cursor-pointer flex justify-between items-center hover:bg-indigo-50 transition-colors group ${value === opt.value
                      ? 'bg-indigo-50/50 text-indigo-700'
                      : 'text-gray-700'
                    }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {value === opt.value && (
                    <Check size={12} className="text-indigo-600 flex-shrink-0" />
                  )}
                </div>
              ))
            ) : (
              !creatable && (
                <div className="px-3 py-4 text-[10px] text-center text-gray-400 italic font-medium uppercase tracking-tight">
                  No matching results found
                </div>
              )
            )}
            {creatable && searchTerm.trim() && !options.some(o => String(o.label).toLowerCase() === searchTerm.trim().toLowerCase()) && (
              <div
                data-kbd-option
                onClick={(e) => {
                  e.stopPropagation();
                  onChange(searchTerm.trim());
                  setIsOpen(false);
                  setSearchTerm("");
                }}
                className="px-3 py-2 text-[13px] md:text-[15px] cursor-pointer flex items-center gap-2 text-indigo-700 hover:bg-indigo-50 border-t border-gray-100 transition-colors"
              >
                <Plus size={13} strokeWidth={2.5} className="shrink-0" />
                <span>Add "<span className="font-semibold">{searchTerm.trim()}</span>"</span>
              </div>
            )}
          </div>

          {/* Always visible Add New at the bottom - Satisfies "every add button show in down" */}
          {onAdd && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onAdd();
                setIsOpen(false);
              }}
              onTouchStart={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onAdd();
                setIsOpen(false);
              }}
              className="w-full border-t border-gray-100 px-3 py-2 text-indigo-600 hover:bg-indigo-50 transition-all flex items-center justify-center gap-2 bg-white active:bg-indigo-100"
            >
              <Plus size={14} strokeWidth={3} />
              <span className="text-[10px] font-black uppercase tracking-widest">Add New</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default SearchableDropdown;
