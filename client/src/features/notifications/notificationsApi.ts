import { api } from '@/app/api';
import type { AppNotification } from '@/types';

export const notificationsApi = api.injectEndpoints({
  endpoints: (build) => ({
    getNotifications: build.query<{ total: number; unread: number; items: AppNotification[] }, void>({
      query: () => '/notifications',
      providesTags: ['Notification'],
    }),
    /** Mark one, those of one contact, or (with {}) all as read. */
    markNotificationsRead: build.mutation<{ count: number }, { id?: string; contactId?: string }>({
      query: (body) => ({ url: '/notifications/read', method: 'POST', body }),
      invalidatesTags: ['Notification'],
    }),
    deleteNotification: build.mutation<void, string>({
      query: (id) => ({ url: `/notifications/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Notification'],
    }),
  }),
});

export const { useGetNotificationsQuery, useMarkNotificationsReadMutation, useDeleteNotificationMutation } = notificationsApi;
