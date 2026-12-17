import { api } from '@/app/api';
import type { Attachment } from '@/types';

export const attachmentsApi = api.injectEndpoints({
  endpoints: (build) => ({
    getAttachments: build.query<Attachment[], void>({
      query: () => '/attachments',
      providesTags: [{ type: 'Attachment', id: 'LIST' }],
    }),
    /** Multipart upload: up to 10 files per request. */
    uploadAttachments: build.mutation<Attachment[], File[]>({
      query: (files) => {
        const body = new FormData();
        files.forEach((f) => body.append('files', f));
        return { url: '/attachments', method: 'POST', body, timeout: 300_000 };
      },
      invalidatesTags: [{ type: 'Attachment', id: 'LIST' }],
    }),
    deleteAttachment: build.mutation<void, string>({
      query: (id) => ({ url: `/attachments/${id}`, method: 'DELETE' }),
      invalidatesTags: [{ type: 'Attachment', id: 'LIST' }, 'Campaign', 'Template'],
    }),
  }),
});

export const { useGetAttachmentsQuery, useUploadAttachmentsMutation, useDeleteAttachmentMutation } = attachmentsApi;
