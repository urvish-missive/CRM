import { api, cleanParams } from '@/app/api';
import type { DashboardStats, EmailMessage, MessageStatus, PageParams, Paginated } from '@/types';

export interface MessageQuery extends PageParams {
  status?: MessageStatus | '';
  campaignId?: string;
  automationId?: string;
  engagement?: 'opened' | 'clicked' | '';
}

export const messagesApi = api.injectEndpoints({
  endpoints: (build) => ({
    getMessages: build.query<Paginated<EmailMessage>, MessageQuery>({
      query: (params) => ({ url: '/messages', params: cleanParams(params) }),
      providesTags: ['Message'],
    }),
    retryMessage: build.mutation<{ ok: true }, string>({
      query: (id) => ({ url: `/messages/${id}/retry`, method: 'POST' }),
      invalidatesTags: ['Message', 'Dashboard', 'Campaign'],
    }),
    getDashboard: build.query<DashboardStats, void>({
      query: () => '/dashboard/stats',
      providesTags: ['Dashboard'],
    }),
  }),
});

export const { useGetMessagesQuery, useRetryMessageMutation, useGetDashboardQuery } = messagesApi;
