import { api } from '@/app/api';
import type { AppNotification } from '@/types';

export const notificationsApi = api.injectEndpoints({
  endpoints: (build) => ({
    getNotifications: build.query<{ unread: number; items: AppNotification[] }, void>({
      query: () => '/notifications',
      providesTags: ['Notification'],
    }),
    /** Mark one, those of one contact, or (with {}) all as read. */
    markNotificationsRead: build.mutation<{ count: number }, { id?: string; contactId?: string }>({
      query: (body) => ({ url: '/notifications/read', method: 'POST', body }),
      invalidatesTags: ['Notification'],
    }),
  }),
});

export const { useGetNotificationsQuery, useMarkNotificationsReadMutation } = notificationsApi;
