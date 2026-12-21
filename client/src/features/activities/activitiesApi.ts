import { api, cleanParams } from '@/app/api';
import type { Activity, ActivityInput, ActivityQuery, Paginated, TaskSummary } from '@/types';

export const activitiesApi = api.injectEndpoints({
  endpoints: (build) => ({
    getActivities: build.query<Paginated<Activity>, ActivityQuery>({
      query: (params) => ({ url: '/activities', params: cleanParams(params) }),
      providesTags: [{ type: 'Activity', id: 'LIST' }],
    }),
    getTaskSummary: build.query<TaskSummary, { assigneeId?: string; todayStart?: string }>({
      query: (params) => ({ url: '/activities/summary', params: cleanParams(params) }),
      providesTags: [{ type: 'Activity', id: 'LIST' }],
    }),
    createActivity: build.mutation<Activity, ActivityInput>({
      query: (body) => ({ url: '/activities', method: 'POST', body }),
      invalidatesTags: [{ type: 'Activity', id: 'LIST' }, 'Dashboard'],
    }),
    updateActivity: build.mutation<Activity, Partial<ActivityInput> & { id: string }>({
      query: ({ id, ...body }) => ({ url: `/activities/${id}`, method: 'PATCH', body }),
      invalidatesTags: [{ type: 'Activity', id: 'LIST' }, 'Dashboard'],
    }),
    deleteActivity: build.mutation<void, string>({
      query: (id) => ({ url: `/activities/${id}`, method: 'DELETE' }),
      invalidatesTags: [{ type: 'Activity', id: 'LIST' }, 'Dashboard'],
    }),
  }),
});

export const {
  useGetActivitiesQuery,
  useGetTaskSummaryQuery,
  useCreateActivityMutation,
  useUpdateActivityMutation,
  useDeleteActivityMutation,
} = activitiesApi;
