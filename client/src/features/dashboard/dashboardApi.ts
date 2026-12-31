import { api, cleanParams } from '@/app/api';
import type { DashboardData, Period } from '@/types';

export const dashboardApi = api.injectEndpoints({
  endpoints: (build) => ({
    getDashboard: build.query<DashboardData, { period: Period; from?: string; to?: string }>({
      query: (params) => ({
        url: '/dashboard',
        params: cleanParams({ ...params, tz: new Date().getTimezoneOffset() }),
      }),
      providesTags: ['Dashboard'],
    }),
  }),
});

export const { useGetDashboardQuery } = dashboardApi;
