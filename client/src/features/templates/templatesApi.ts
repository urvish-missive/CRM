import { api } from '@/app/api';
import type { LibraryTemplate, PreviewResult, Template } from '@/types';

type TemplateInput = Pick<Template, 'name' | 'subject' | 'html'> & { attachmentIds?: string[] };

export const templatesApi = api.injectEndpoints({
  endpoints: (build) => ({
    getTemplates: build.query<Template[], void>({
      query: () => '/templates',
      providesTags: (result) => [
        { type: 'Template', id: 'LIST' },
        ...(result?.map((t) => ({ type: 'Template' as const, id: t.id })) ?? []),
      ],
    }),
    getTemplate: build.query<Template, string>({
      query: (id) => `/templates/${id}`,
      providesTags: (_r, _e, id) => [{ type: 'Template', id }],
    }),
    createTemplate: build.mutation<Template, TemplateInput>({
      query: (body) => ({ url: '/templates', method: 'POST', body }),
      invalidatesTags: [{ type: 'Template', id: 'LIST' }],
    }),
    updateTemplate: build.mutation<Template, Partial<TemplateInput> & { id: string }>({
      query: ({ id, ...body }) => ({ url: `/templates/${id}`, method: 'PATCH', body }),
      invalidatesTags: (_r, _e, { id }) => [{ type: 'Template', id }, { type: 'Template', id: 'LIST' }],
    }),
    duplicateTemplate: build.mutation<Template, string>({
      query: (id) => ({ url: `/templates/${id}/duplicate`, method: 'POST' }),
      invalidatesTags: [{ type: 'Template', id: 'LIST' }],
    }),
    deleteTemplate: build.mutation<void, string>({
      query: (id) => ({ url: `/templates/${id}`, method: 'DELETE' }),
      invalidatesTags: [{ type: 'Template', id: 'LIST' }],
    }),
    previewTemplate: build.mutation<
      PreviewResult,
      { subject: string; html: string; previewText?: string | null; contactId?: string | null; senderId?: string | null }
    >({
      query: (body) => ({ url: '/templates/preview', method: 'POST', body }),
    }),
    getTemplateLibrary: build.query<LibraryTemplate[], void>({
      query: () => '/templates/library',
      keepUnusedDataFor: 3600,
    }),
    copyLibraryTemplate: build.mutation<Template, string>({
      query: (key) => ({ url: `/templates/library/${key}/use`, method: 'POST' }),
      invalidatesTags: [{ type: 'Template', id: 'LIST' }],
    }),
    sendTemplateTest: build.mutation<{ ok: true }, { id: string; to: string }>({
      query: ({ id, to }) => ({ url: `/templates/${id}/test`, method: 'POST', body: { to } }),
    }),
  }),
});

export const {
  useGetTemplatesQuery,
  useGetTemplateQuery,
  useCreateTemplateMutation,
  useUpdateTemplateMutation,
  useDuplicateTemplateMutation,
  useDeleteTemplateMutation,
  usePreviewTemplateMutation,
  useSendTemplateTestMutation,
  useGetTemplateLibraryQuery,
  useCopyLibraryTemplateMutation,
} = templatesApi;
