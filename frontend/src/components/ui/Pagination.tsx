import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface PaginationProps {
  page: number;
  limit?: number;
  total: number;
  onPageChange: (nextPage: number) => void;
  itemLabel?: string;
  className?: string;
}

export const DEFAULT_PAGE_SIZE = 8;

export function Pagination({
  page,
  limit = DEFAULT_PAGE_SIZE,
  total,
  onPageChange,
  itemLabel = 'records',
  className = ''
}: PaginationProps) {
  // Hide pagination completely when all records fit on a single page (<= 8)
  if (total <= limit) {
    return null;
  }

  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startItem = (safePage - 1) * limit + 1;
  const endItem = Math.min(total, safePage * limit);

  const getPageNumbers = (): Array<number | 'ellipsis'> => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages: Array<number | 'ellipsis'> = [1];
    if (safePage > 3) pages.push('ellipsis');
    const start = Math.max(2, safePage - 1);
    const end = Math.min(totalPages - 1, safePage + 1);
    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    if (safePage < totalPages - 2) pages.push('ellipsis');
    pages.push(totalPages);
    return pages;
  };

  return (
    <div
      className={`flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-neutral-200 bg-white px-4 py-3 text-xs dark:border-neutral-800 dark:bg-neutral-900 ${className}`}
    >
      <span className="text-neutral-500 dark:text-neutral-400">
        Showing{' '}
        <strong className="text-neutral-900 dark:text-neutral-100">
          {startItem}–{endItem}
        </strong>{' '}
        of <strong className="text-neutral-900 dark:text-neutral-100">{total}</strong> {itemLabel}
      </span>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, safePage - 1))}
          disabled={safePage <= 1}
          className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-3 py-1.5 font-medium text-neutral-700 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Previous
        </button>

        {getPageNumbers().map((item, idx) =>
          item === 'ellipsis' ? (
            <span key={`el-${idx}`} className="px-1.5 text-neutral-400">
              …
            </span>
          ) : (
            <button
              key={item}
              type="button"
              onClick={() => onPageChange(item)}
              aria-current={item === safePage ? 'page' : undefined}
              className={`min-w-[30px] rounded-md border px-2.5 py-1.5 font-mono font-medium transition-colors ${
                item === safePage
                  ? 'border-brand-600 bg-brand-600 text-white'
                  : 'border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700'
              }`}
            >
              {item}
            </button>
          )
        )}

        <button
          type="button"
          onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
          disabled={safePage >= totalPages}
          className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-3 py-1.5 font-medium text-neutral-700 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" />
        </button>

        <span className="ml-1 hidden sm:inline font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
          Page {safePage} of {totalPages}
        </span>
      </div>
    </div>
  );
}
