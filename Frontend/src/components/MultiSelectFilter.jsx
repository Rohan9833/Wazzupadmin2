import React, { useState, useRef, useEffect } from 'react';
import { FaSearch, FaChevronDown } from 'react-icons/fa';

export const MultiSelectFilter = ({
  title,
  options = [],
  selected = [],
  setSelected,
  reverse = false,
  setReverse = () => {},
  placeholder = "Search...",
  maxDisplay = 3,
  className = "",
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const dropdownRef = useRef(null);
  const buttonRef = useRef(null);
  const containerRef = useRef(null);

  const filteredOptions = options.filter(option =>
    option.toLowerCase().includes(searchTerm.toLowerCase())
  );

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target) &&
        !buttonRef.current.contains(event.target)
      ) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // REMOVED the scroll listener that was closing the dropdown

  const toggleOption = (option) => {
    if (selected.includes(option)) {
      setSelected(selected.filter(item => item !== option));
    } else {
      setSelected([...selected, option]);
    }
  };

  const toggleSelectAll = () => {
    if (selected.length === filteredOptions.length && filteredOptions.length > 0) {
      setSelected(selected.filter(item => !filteredOptions.includes(item)));
    } else {
      const newSelected = [...selected];
      filteredOptions.forEach(option => {
        if (!newSelected.includes(option)) {
          newSelected.push(option);
        }
      });
      setSelected(newSelected);
    }
  };

  const clearAll = () => {
    setSelected([]);
  };

  const removeSelected = (option) => {
    setSelected(selected.filter(item => item !== option));
  };

  const getButtonText = () => {
    if (selected.length === 0) return title;
    if (selected.length <= maxDisplay) {
      return selected.join(", ");
    }
    return `${selected.slice(0, maxDisplay).join(", ")} +${selected.length - maxDisplay} more`;
  };

  const allSelected = filteredOptions.length > 0 && 
    filteredOptions.every(option => selected.includes(option));

  const getDropdownStyle = () => {
    if (containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const windowHeight = window.innerHeight;
      const spaceBelow = windowHeight - rect.bottom;
      const dropdownHeight = 350;
      
      // Increased width to 300px for better visibility
      const dropdownWidth = Math.max(rect.width, 300);
      
      if (spaceBelow < dropdownHeight && rect.top > dropdownHeight) {
        return {
          position: 'fixed',
          bottom: `${windowHeight - rect.top + 4}px`,
          left: `${rect.left}px`,
          width: `${dropdownWidth}px`,
          maxHeight: `${Math.min(rect.top - 20, 350)}px`,
          zIndex: 99999,
        };
      }
      
      return {
        position: 'fixed',
        top: `${rect.bottom + 4}px`,
        left: `${rect.left}px`,
        width: `${dropdownWidth}px`,
        maxHeight: '350px',
        zIndex: 99999,
      };
    }
    return {};
  };

  return (
    <div className={`multi-select-filter-container ${className}`} ref={containerRef}>
      <button
        ref={buttonRef}
        onClick={() => setIsOpen(!isOpen)}
        className="w-full min-w-[100px] border border-gray-300 rounded px-2 py-1 text-xs text-gray-700 bg-white hover:bg-gray-50 flex items-center justify-between"
      >
        <span className="truncate flex-1 text-left">{getButtonText()}</span>
        <FaChevronDown className={`ml-1 text-gray-400 transition-transform flex-shrink-0 ${isOpen ? 'rotate-180' : ''}`} size={10} />
      </button>

      {selected.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1 max-w-full">
          {selected.slice(0, maxDisplay).map((item) => (
            <span
              key={item}
              className="inline-flex items-center px-1 py-0.5 rounded text-[10px] bg-blue-100 text-blue-800 max-w-full"
            >
              <span className="truncate">{item.length > 10 ? `${item.substring(0, 10)}...` : item}</span>
              <button
                onClick={() => removeSelected(item)}
                className="ml-1 text-blue-600 hover:text-blue-800 flex-shrink-0"
              >
                ×
              </button>
            </span>
          ))}
          {selected.length > maxDisplay && (
            <span className="inline-flex items-center px-1 py-0.5 rounded text-[10px] bg-blue-100 text-blue-800 flex-shrink-0">
              +{selected.length - maxDisplay}
            </span>
          )}
        </div>
      )}

      {isOpen && (
        <div
          ref={dropdownRef}
          style={getDropdownStyle()}
          className="bg-white border border-gray-300 rounded-lg shadow-2xl overflow-hidden multi-select-filter-dropdown"
        >
          <div className="p-3 border-b border-gray-200 bg-gray-50">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-gray-700">{title}</span>
              <button
                onClick={clearAll}
                className="text-xs text-blue-600 hover:text-blue-800"
              >
                Clear
              </button>
            </div>

            <div className="mt-2 relative">
              <FaSearch className="absolute left-2 top-1/2 transform -translate-y-1/2 text-gray-400" size={12} />
              <input
                type="text"
                placeholder={placeholder}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-7 pr-2 py-1 text-xs border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-500"
                onClick={(e) => e.stopPropagation()}
              />
            </div>
            <div className="mt-2 flex items-center">
  <input
    id={`${title}-reverse`}
    type="checkbox"
    checked={reverse}
    onChange={(e) => setReverse(e.target.checked)}
    className="mr-2"
  />
  <label
    htmlFor={`${title}-reverse`}
    className="text-xs text-gray-700 cursor-pointer"
  >
    Exclude selected
  </label>
</div>
          </div>

          <div className="max-h-56 overflow-y-auto">
            {filteredOptions.length === 0 ? (
              <div className="p-3 text-center text-xs text-gray-500">
                No options found
              </div>
            ) : (
              <>
                <div className="px-3 py-1 hover:bg-gray-50 border-b border-gray-100">
                  <label className="flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleSelectAll}
                      className="mr-2 flex-shrink-0"
                    />
                    <span className="text-xs font-medium text-gray-700 truncate">
                      Select All ({filteredOptions.length})
                    </span>
                  </label>
                </div>

                {filteredOptions.map((option) => (
                  <div key={option} className="px-3 py-1 hover:bg-gray-50">
                    <label className="flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selected.includes(option)}
                        onChange={() => toggleOption(option)}
                        className="mr-2 flex-shrink-0"
                      />
                      <span className="text-xs text-gray-700 truncate">{option}</span>
                    </label>
                  </div>
                ))}
              </>
            )}
          </div>

          <div className="p-2 border-t border-gray-200 bg-gray-50 flex justify-between">
            <span className="text-xs text-gray-500">
              {selected.length} selected
            </span>
            <button
              onClick={() => setIsOpen(false)}
              className="px-3 py-1 text-xs bg-blue-600 text-white rounded hover:bg-blue-700 flex-shrink-0"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
};