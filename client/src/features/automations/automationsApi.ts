import { api, cleanParams } from '@/app/api';
import type { Automation, AutomationInput, AutomationRun, Paginated } from '@/types';

export const automationsApi = api.injectEndpoints({
  endpoints: (build) => ({
    getAutomations: build.query<Automation[], void>({ query: () => '/automations', providesTags: ['Automation'] }),
    getAutomationRuns: build.query<Paginated<AutomationRun>, { page?: number; pageSize?: number; automationId?: string }>({
      query: (params) => ({ url: '/automations/runs', params: cleanParams(params) }),
      providesTags: ['Automation'],
    }),
    createAutomation: build.mutation<Automation, AutomationInput>({
      query: (body) => ({ url: '/automations', method: 'POST', body }),
      invalidatesTags: ['Automation'],
    }),
    /** The whole rule, or only { enabled } to switch it on or off. */
    updateAutomation: build.mutation<Automation, { id: string; body: AutomationInput | { enabled: boolean } }>({
      query: ({ id, body }) => ({ url: `/automations/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['Automation'],
    }),
    deleteAutomation: build.mutation<void, string>({
      query: (id) => ({ url: `/automations/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Automation'],
    }),
  }),
});

export const {
  useGetAutomationsQuery,
  useGetAutomationRunsQuery,
  useCreateAutomationMutation,
  useUpdateAutomationMutation,
  useDeleteAutomationMutation,
} = automationsApi;
