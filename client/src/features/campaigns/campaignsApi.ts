import { api, cleanParams } from '@/app/api';
import type { Campaign, CampaignInput, CampaignStatus, PageParams, Paginated } from '@/types';

type Action = 'send' | 'unschedule' | 'pause' | 'resume' | 'activate';

const invalidateOne = (id: string) => [
  { type: 'Campaign' as const, id },
  { type: 'Campaign' as const, id: 'LIST' },
  'Dashboard' as const,
  'Message' as const,
];

export const campaignsApi = api.injectEndpoints({
  endpoints: (build) => ({
    getCampaigns: build.query<Paginated<Campaign>, PageParams & { status?: CampaignStatus | ''; kind?: 'once' | 'automatic' | '' }>({
      query: (params) => ({ url: '/campaigns', params: cleanParams(params) }),
      providesTags: (result) => [
        { type: 'Campaign', id: 'LIST' },
        ...(result?.data.map((c) => ({ type: 'Campaign' as const, id: c.id })) ?? []),
      ],
    }),
    getCampaign: build.query<Campaign, string>({
      query: (id) => `/campaigns/${id}`,
      providesTags: (_r, _e, id) => [{ type: 'Campaign', id }],
    }),
    createCampaign: build.mutation<Campaign, CampaignInput>({
      query: (body) => ({ url: '/campaigns', method: 'POST', body }),
      invalidatesTags: [{ type: 'Campaign', id: 'LIST' }, 'Dashboard'],
    }),
    updateCampaign: build.mutation<Campaign, Partial<CampaignInput> & { id: string }>({
      query: ({ id, ...body }) => ({ url: `/campaigns/${id}`, method: 'PATCH', body }),
      invalidatesTags: (_r, _e, { id }) => invalidateOne(id),
    }),
    deleteCampaign: build.mutation<void, string>({
      query: (id) => ({ url: `/campaigns/${id}`, method: 'DELETE' }),
      invalidatesTags: [{ type: 'Campaign', id: 'LIST' }, 'Dashboard'],
    }),
    duplicateCampaign: build.mutation<Campaign, string>({
      query: (id) => ({ url: `/campaigns/${id}/duplicate`, method: 'POST' }),
      invalidatesTags: [{ type: 'Campaign', id: 'LIST' }],
    }),
    campaignAction: build.mutation<Campaign, { id: string; action: Action }>({
      query: ({ id, action }) => ({ url: `/campaigns/${id}/${action}`, method: 'POST' }),
      invalidatesTags: (_r, _e, { id }) => invalidateOne(id),
    }),
    scheduleCampaign: build.mutation<Campaign, { id: string; scheduledAt: string }>({
      query: ({ id, scheduledAt }) => ({ url: `/campaigns/${id}/schedule`, method: 'POST', body: { scheduledAt } }),
      invalidatesTags: (_r, _e, { id }) => invalidateOne(id),
    }),
    sendCampaignTest: build.mutation<{ ok: true }, { id: string; to: string }>({
      query: ({ id, to }) => ({ url: `/campaigns/${id}/test`, method: 'POST', body: { to } }),
    }),
  }),
});

export const {
  useGetCampaignsQuery,
  useGetCampaignQuery,
  useCreateCampaignMutation,
  useUpdateCampaignMutation,
  useDeleteCampaignMutation,
  useDuplicateCampaignMutation,
  useCampaignActionMutation,
  useScheduleCampaignMutation,
  useSendCampaignTestMutation,
} = campaignsApi;
