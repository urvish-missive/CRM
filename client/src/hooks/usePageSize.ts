import { useState } from 'react';

export const PAGE_SIZES = [10, 25, 50, 100];
const STORAGE_KEY = 'sales-crm.rows-per-page';

/** Rows per page for the tables. One choice for all of them, remembered in this browser. */
export function usePageSize() {
  const [pageSize, setPageSize] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(STORAGE_KEY));
      return PAGE_SIZES.includes(saved) ? saved : 25;
    } catch {
      return 25;
    }
  });
  const change = (size: number) => {
    setPageSize(size);
    try {
      localStorage.setItem(STORAGE_KEY, String(size));
    } catch {
      /* storage blocked: the choice lasts until the page is reloaded */
    }
  };
  return [pageSize, change] as const;
}
