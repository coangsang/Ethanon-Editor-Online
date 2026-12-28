import { useEffect } from 'react';
import type { ReactNode } from 'react';
import './PickerDialog.css';

/** Modal frame of the pickers: title, close button, content, and Cancel. Escape closes it. */
export function PickerDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-label={title} className="picker-dialog flex flex-col w-[600px] h-[80vh] max-h-[800px] border rounded-lg shadow-2xl overflow-hidden">
        <div className="picker-dialog-bar flex items-center justify-between px-4 py-3 border-b">
          <h2 className="text-sm font-semibold uppercase tracking-wider">{title}</h2>
          <button
            onClick={onClose}
            className="text-[#a2a5aa] hover:text-[#eceeef] transition-colors"
            title="Close (Esc)"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 min-h-0 relative">
          {children}
        </div>

        <div className="picker-dialog-bar px-4 py-3 border-t flex justify-end gap-2">
          <button
            onClick={onClose}
            className="picker-dialog-button px-4 py-1.5 text-sm font-medium transition-colors"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
