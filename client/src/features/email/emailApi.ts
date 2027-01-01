import { api, cleanParams } from '@/app/api';
import type {
  AttachmentMeta,
  Campaign,
  CampaignDetail,
  CampaignInput,
  ContactSelection,
  MessageTemplate,
  RepliesStatus,
  SenderAccount,
  SenderInput,
  StepChannel,
  TemplateInput,
} from '@/types';

export interface CampaignQuery {
  id: string;
  page?: number;
  pageSize?: number;
  show?: 'noreply' | 'replied' | 'stopped' | '';
  /** Only people whose next email is this one (0 = the first). */
  next?: number;
}

export interface AddResult {
  matched: number;
  doNotContact: number;
  noEmail: number;
  added: number;
  alreadyIn: number;
  notYours: number;
}

export const emailApi = api.injectEndpoints({
  endpoints: (build) => ({
    // ---- Sending accounts ----
    getSenders: build.query<SenderAccount[], void>({
      query: () => '/email/senders',
      providesTags: ['Sender'],
    }),
    createSender: build.mutation<SenderAccount, SenderInput>({
      query: (body) => ({ url: '/email/senders', method: 'POST', body }),
      invalidatesTags: ['Sender'],
    }),
    updateSender: build.mutation<SenderAccount, Partial<SenderInput> & { id: string }>({
      query: ({ id, ...body }) => ({ url: `/email/senders/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['Sender', 'Campaign'],
    }),
    deleteSender: build.mutation<void, string>({
      query: (id) => ({ url: `/email/senders/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Sender', 'Campaign'],
    }),
    testSender: build.mutation<SenderAccount, { id: string; to?: string }>({
      query: ({ id, to }) => ({ url: `/email/senders/${id}/test`, method: 'POST', body: to ? { to } : {} }),
      invalidatesTags: ['Sender'],
    }),

    /** By mailbox id; null until the database has the tables for it. */
    getRepliesStatus: build.query<Record<string, RepliesStatus> | null, void>({
      query: () => '/email/senders/replies',
      providesTags: ['Sender'],
    }),
    saveReplies: build.mutation<void, { id: string; enabled: boolean; host: string; port: number }>({
      query: ({ id, ...body }) => ({ url: `/email/senders/${id}/replies`, method: 'PUT', body }),
      invalidatesTags: ['Sender'],
    }),
    checkReplies: build.mutation<{ saved: number }, string>({
      query: (id) => ({ url: `/email/senders/${id}/replies/check`, method: 'POST' }),
      // Also after a failed check: the card shows what went wrong.
      invalidatesTags: ['Sender', 'Notification', 'Activity', 'Contact', 'Campaign', 'Dashboard'],
    }),

    // ---- Templates ----
    getTemplates: build.query<MessageTemplate[], { channel?: StepChannel } | void>({
      query: (params) => ({ url: '/email/templates', params: params ?? {} }),
      providesTags: ['Template'],
    }),
    createTemplate: build.mutation<MessageTemplate, TemplateInput>({
      query: (body) => ({ url: '/email/templates', method: 'POST', body }),
      invalidatesTags: ['Template'],
    }),
    updateTemplate: build.mutation<MessageTemplate, Partial<TemplateInput> & { id: string }>({
      query: ({ id, ...body }) => ({ url: `/email/templates/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['Template'],
    }),
    deleteTemplate: build.mutation<void, string>({
      query: (id) => ({ url: `/email/templates/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Template'],
    }),

    // ---- Campaigns ----
    getCampaigns: build.query<Campaign[], void>({
      query: () => '/email/campaigns',
      providesTags: ['Campaign'],
    }),
    getCampaign: build.query<CampaignDetail, CampaignQuery>({
      query: ({ id, ...params }) => ({ url: `/email/campaigns/${id}`, params: cleanParams(params) }),
      providesTags: ['Campaign'],
    }),
    createCampaign: build.mutation<Campaign, CampaignInput>({
      query: (body) => ({ url: '/email/campaigns', method: 'POST', body }),
      invalidatesTags: ['Campaign'],
    }),
    updateCampaign: build.mutation<Campaign, Partial<CampaignInput> & { id: string }>({
      query: ({ id, ...body }) => ({ url: `/email/campaigns/${id}`, method: 'PATCH', body }),
      invalidatesTags: ['Campaign'],
    }),
    deleteCampaign: build.mutation<void, string>({
      query: (id) => ({ url: `/email/campaigns/${id}`, method: 'DELETE' }),
      invalidatesTags: ['Campaign', 'Contact'],
    }),
    addCampaignContacts: build.mutation<AddResult, ContactSelection & { id: string }>({
      query: ({ id, ...body }) => ({ url: `/email/campaigns/${id}/contacts`, method: 'POST', body }),
      invalidatesTags: ['Campaign', 'Contact'],
    }),
    campaignPeople: build.mutation<{ changed: number }, { id: string; action: 'replied' | 'stop' | 'resume' | 'remove'; ids: string[] }>({
      query: ({ id, ...body }) => ({ url: `/email/campaigns/${id}/people`, method: 'POST', body }),
      invalidatesTags: ['Campaign', 'Contact', 'Activity'],
    }),
    sendNextNow: build.mutation<{ sending: number }, { id: string; people: { id: string; stepIndex: number }[] }>({
      query: ({ id, people }) => ({ url: `/email/campaigns/${id}/send`, method: 'POST', body: { people } }),
      invalidatesTags: ['Campaign'],
    }),
    startCampaign: build.mutation<Campaign, string>({
      query: (id) => ({ url: `/email/campaigns/${id}/start`, method: 'POST' }),
      invalidatesTags: ['Campaign'],
    }),
    pauseCampaign: build.mutation<Campaign, string>({
      query: (id) => ({ url: `/email/campaigns/${id}/pause`, method: 'POST' }),
      invalidatesTags: ['Campaign'],
    }),
    uploadAttachment: build.mutation<AttachmentMeta, File>({
      query: (file) => {
        const form = new FormData();
        form.append('file', file);
        return { url: '/email/attachments', method: 'POST', body: form };
      },
    }),
    getAttachments: build.query<AttachmentMeta[], string[]>({
      query: (ids) => ({ url: '/email/attachments', params: { ids: ids.join(',') } }),
    }),
  }),
});

export const {
  useUploadAttachmentMutation,
  useGetAttachmentsQuery,
  useGetSendersQuery,
  useCreateSenderMutation,
  useUpdateSenderMutation,
  useDeleteSenderMutation,
  useTestSenderMutation,
  useGetRepliesStatusQuery,
  useSaveRepliesMutation,
  useCheckRepliesMutation,
  useGetTemplatesQuery,
  useCreateTemplateMutation,
  useUpdateTemplateMutation,
  useDeleteTemplateMutation,
  useGetCampaignsQuery,
  useGetCampaignQuery,
  useCreateCampaignMutation,
  useUpdateCampaignMutation,
  useDeleteCampaignMutation,
  useAddCampaignContactsMutation,
  useCampaignPeopleMutation,
  useSendNextNowMutation,
  useStartCampaignMutation,
  usePauseCampaignMutation,
} = emailApi;
