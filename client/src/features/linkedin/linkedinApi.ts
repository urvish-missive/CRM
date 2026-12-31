import { api, cleanParams } from '@/app/api';
import type { LinkedInBulkInput, LinkedInBulkResult, LinkedInItem, LinkedInKind, Paginated } from '@/types';

export interface LinkedInQuery {
  page?: number;
  status?: 'open' | 'SENT' | 'SKIPPED';
  assigneeId?: string;
  search?: string;
  kind?: LinkedInKind | '';
}

export const linkedinApi = api.injectEndpoints({
  endpoints: (build) => ({
    getLinkedInQueue: build.query<Paginated<LinkedInItem>, LinkedInQuery>({
      query: (params) => ({ url: '/linkedin', params: cleanParams(params) }),
      providesTags: ['LinkedIn'],
    }),
    getLinkedInSummary: build.query<{ ready: number; drafting: number; sentToday: number }, void>({
      query: () => '/linkedin/summary',
      providesTags: ['LinkedIn'],
    }),
    queueLinkedIn: build.mutation<LinkedInBulkResult, LinkedInBulkInput>({
      query: (body) => ({ url: '/linkedin/bulk', method: 'POST', body }),
      invalidatesTags: ['LinkedIn'],
    }),
    addLinkedInMessage: build.mutation<LinkedInItem, { contactId: string; kind: LinkedInKind; message: string }>({
      query: (body) => ({ url: '/linkedin', method: 'POST', body }),
      invalidatesTags: ['LinkedIn'],
    }),
    updateLinkedInItem: build.mutation<LinkedInItem, { id: string; message?: string; status?: 'READY' | 'SENT' | 'SKIPPED'; assigneeId?: string | null; connected?: true }>({
      query: ({ id, ...body }) => ({ url: `/linkedin/${id}`, method: 'PATCH', body }),
      invalidatesTags: (_r, _e, { status, connected }) => (status === 'SENT' || connected ? ['LinkedIn', 'Activity', 'Contact'] : ['LinkedIn']),
    }),
    regenerateLinkedInItem: build.mutation<LinkedInItem, { id: string; instructions?: string }>({
      query: ({ id, ...body }) => ({ url: `/linkedin/${id}/regenerate`, method: 'POST', body }),
      invalidatesTags: ['LinkedIn'],
    }),
    syncConnections: build.mutation<{ inFile: number; matched: number; newlyConnected: number; notInCrm: number; added: number }, { file: File; addNew: boolean }>({
      query: ({ file, addNew }) => {
        const body = new FormData();
        body.append('file', file);
        body.append('addNew', String(addNew));
        return { url: '/linkedin/connections', method: 'POST', body };
      },
      invalidatesTags: ['LinkedIn', 'Contact', 'Company', 'Dashboard'],
    }),
    deleteLinkedInItem: build.mutation<void, string>({
      query: (id) => ({ url: `/linkedin/${id}`, method: 'DELETE' }),
      invalidatesTags: ['LinkedIn'],
    }),
  }),
});

export const {
  useGetLinkedInQueueQuery,
  useGetLinkedInSummaryQuery,
  useQueueLinkedInMutation,
  useAddLinkedInMessageMutation,
  useUpdateLinkedInItemMutation,
  useRegenerateLinkedInItemMutation,
  useSyncConnectionsMutation,
  useDeleteLinkedInItemMutation,
} = linkedinApi;
