import { createPortal } from 'react-dom';
import { useApiLoading } from '@/app/loading';
import { Spinner } from '@/components/ui';

/** Moving bar at the top and a small "Loading…" label while an API call is running. Render once. */
export function ApiLoader() {
  const loading = useApiLoading();
  return createPortal(
    <div role="status" className="pointer-events-none">
      {loading && (
        <>
          <div className="fixed inset-x-0 top-0 z-[100] h-1 overflow-hidden bg-brand-100">
            <div className="api-loader-bar h-full w-2/5 rounded-full bg-gradient-to-r from-red-600 to-orange-500" />
          </div>
          <div className="fixed inset-x-0 bottom-6 z-[100] flex justify-center">
            <span className="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-lg">
              <Spinner className="text-brand-600" /> Loading…
            </span>
          </div>
        </>
      )}
    </div>,
    document.body,
  );
}
