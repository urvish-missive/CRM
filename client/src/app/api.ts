import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from '@reduxjs/toolkit/query/react';
import { withApiLoader } from './loading';
import { loggedOut } from '@/features/auth/authSlice';

interface TokenState {
  auth: { token: string | null };
}

const rawBaseQuery = fetchBaseQuery({
  baseUrl: import.meta.env.VITE_API_URL || '/api',
  prepareHeaders: (headers, { getState }) => {
    const token = (getState() as TokenState).auth.token;
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return headers;
  },
});

/** Signs the user out whenever the API rejects their session. */
const baseQueryWithAuth: BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError> = async (
  args,
  api,
  extraOptions,
) => {
  const result = await withApiLoader(api, Promise.resolve(rawBaseQuery(args, api, extraOptions)));
  const url = typeof args === 'string' ? args : args.url;
  if (result.error?.status === 401 && !url.startsWith('/auth/login')) {
    api.dispatch(loggedOut());
  }
  return result;
};

/**
 * Single RTK Query API slice. Each feature adds its endpoints with `api.injectEndpoints`,
 * so caching and tag invalidation work across features.
 */
export const api = createApi({
  reducerPath: 'api',
  baseQuery: baseQueryWithAuth,
  tagTypes: ['Session', 'Team', 'Invite', 'Stage', 'Company', 'Contact', 'Deal', 'Activity', 'Dashboard', 'Sender', 'Template', 'Campaign', 'LinkedIn', 'Workspace', 'Automation', 'Notification'],
  refetchOnReconnect: true,
  endpoints: () => ({}),
});

/** Strip empty filter values so they aren't sent as `?status=`. */
export function cleanParams<T extends object>(params: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''),
  ) as Partial<T>;
}
