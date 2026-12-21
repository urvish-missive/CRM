import { api } from '@/app/api';
import type { Stage, StageKind, Workspace } from '@/types';
import { workspaceUpdated } from '@/features/auth/authSlice';

export interface SampleCounts {
  companies: number;
  contacts: number;
  deals: number;
  teammates: number;
}

export interface FormsInfo {
  enabled: boolean;
  key: string | null;
  endpoint: string;
  local: boolean;
  received: number;
}

export const settingsApi = api.injectEndpoints({
  endpoints: (build) => ({
    updateWorkspace: build.mutation<Workspace, { name?: string; currency?: string }>({
      query: (body) => ({ url: '/workspace', method: 'PATCH', body }),
      invalidatesTags: ['Session'],
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        const { data } = await queryFulfilled;
        dispatch(workspaceUpdated(data));
      },
    }),
    getForms: build.query<FormsInfo, void>({
      query: () => '/workspace/forms',
      providesTags: ['Workspace'],
    }),
    createFormKey: build.mutation<FormsInfo, void>({
      query: () => ({ url: '/workspace/forms/key', method: 'POST' }),
      invalidatesTags: ['Workspace'],
    }),
    turnOffForms: build.mutation<void, void>({
      query: () => ({ url: '/workspace/forms/key', method: 'DELETE' }),
      invalidatesTags: ['Workspace'],
    }),
    getSampleData: build.query<SampleCounts, void>({
      query: () => '/workspace/sample-data',
      providesTags: ['Contact', 'Company', 'Deal', 'Team'],
    }),
    removeSampleData: build.mutation<SampleCounts, void>({
      query: () => ({ url: '/workspace/sample-data', method: 'DELETE' }),
      invalidatesTags: ['Contact', 'Company', 'Deal', 'Activity', 'Dashboard', 'Team', 'Stage', 'LinkedIn', 'Campaign'],
    }),
    getStages: build.query<Stage[], void>({
      query: () => '/workspace/stages',
      providesTags: ['Stage'],
    }),
    createStage: build.mutation<Stage, { name: string; probability: number; kind: StageKind }>({
      query: (body) => ({ url: '/workspace/stages', method: 'POST', body }),
      invalidatesTags: ['Stage', 'Deal', 'Dashboard'],
    }),
    updateStage: build.mutation<Stage, { id: string; name?: string; probability?: number; kind?: StageKind }>({
      query: ({ id, ...body }) => ({ url: `/workspace/stages/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['Stage', 'Deal', 'Dashboard'],
    }),
    reorderStages: build.mutation<void, string[]>({
      query: (ids) => ({ url: '/workspace/stages/order', method: 'PUT', body: { ids } }),
      invalidatesTags: ['Stage', 'Deal', 'Dashboard'],
    }),
    deleteStage: build.mutation<void, { id: string; moveTo?: string }>({
      query: ({ id, moveTo }) => ({ url: `/workspace/stages/${id}`, method: 'DELETE', params: moveTo ? { moveTo } : {} }),
      invalidatesTags: ['Stage', 'Deal', 'Dashboard'],
    }),
  }),
});

export const {
  useUpdateWorkspaceMutation,
  useGetStagesQuery,
  useCreateStageMutation,
  useUpdateStageMutation,
  useReorderStagesMutation,
  useDeleteStageMutation,
  useGetSampleDataQuery,
  useRemoveSampleDataMutation,
  useGetFormsQuery,
  useCreateFormKeyMutation,
  useTurnOffFormsMutation,
} = settingsApi;
