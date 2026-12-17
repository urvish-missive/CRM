export interface User {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export interface AuthResponse {
  token: string;
  user: User;
}

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Paginated<T> {
  data: T[];
  meta: PageMeta;
}

export interface PageParams {
  page?: number;
  pageSize?: number;
  search?: string;
}

export type ContactStatus = 'SUBSCRIBED' | 'UNSUBSCRIBED' | 'BOUNCED';

export interface Tag {
  id: string;
  name: string;
  contactCount?: number;
}

export interface Contact {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  company: string | null;
  status: ContactStatus;
  attributes: Record<string, string | number | boolean> | null;
  unsubscribedAt: string | null;
  tags: Tag[];
  listCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ContactDetail extends Contact {
  lists: { id: string; name: string }[];
  messages: Pick<EmailMessage, 'id' | 'subject' | 'status' | 'sentAt' | 'openedAt' | 'clickedAt' | 'createdAt'>[];
}

export interface ContactInput {
  email: string;
  firstName?: string | null;
  lastName?: string | null;
  company?: string | null;
  status?: ContactStatus;
  tags?: string[];
  listIds?: string[];
}

export type BulkContactAction =
  | { action: 'delete' | 'unsubscribe' | 'resubscribe'; ids: string[] }
  | { action: 'addTags'; ids: string[]; tags: string[] }
  | { action: 'addToList' | 'removeFromList'; ids: string[]; listId: string };

export interface ImportResult {
  total: number;
  created: number;
  updated: number;
  skipped: number;
  errors: { row: number; message: string }[];
}

export interface ContactList {
  id: string;
  name: string;
  description: string | null;
  memberCount: number;
  subscribedCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface Template {
  id: string;
  name: string;
  subject: string;
  html: string;
  attachments?: AttachmentRef[];
  createdAt: string;
  updatedAt: string;
}

export type CampaignStatus = 'DRAFT' | 'SCHEDULED' | 'SENDING' | 'ACTIVE' | 'PAUSED' | 'SENT' | 'FAILED';

export interface CampaignStats {
  total: number;
  queued: number;
  sent: number;
  failed: number;
  opened: number;
  clicked: number;
  openRate: number;
  clickRate: number;
}

export interface CampaignRecipientSummary {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  company: string | null;
  status: ContactStatus;
}

export interface Campaign {
  id: string;
  name: string;
  subject: string;
  previewText: string | null;
  html?: string;
  fromName: string | null;
  fromEmail: string | null;
  listId: string | null;
  templateId: string | null;
  senderId: string | null;
  sendIntervalSeconds: number;
  /** null = one-time send to a list; otherwise sent automatically when this happens. */
  triggerType: TriggerType | null;
  triggerValue: string | null;
  /** Automatic campaigns: minutes to wait after the trigger. */
  delayMinutes: number;
  sender: Pick<Sender, "id" | "label" | "fromName" | "fromEmail" | "status"> | null;
  attachments?: AttachmentRef[];
  recipients?: CampaignRecipientSummary[];
  _count?: { recipients: number };
  status: CampaignStatus;
  scheduledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  totalRecipients: number;
  createdAt: string;
  updatedAt: string;
  list: { id: string; name: string } | null;
  stats: CampaignStats;
}

export interface CampaignInput {
  name: string;
  subject?: string;
  previewText?: string | null;
  html?: string;
  fromName?: string | null;
  fromEmail?: string | null;
  listId?: string | null;
  recipientIds?: string[];
  templateId?: string | null;
  senderId?: string | null;
  sendIntervalSeconds?: number;
  triggerType?: TriggerType | null;
  triggerValue?: string | null;
  delayMinutes?: number;
  attachmentIds?: string[];
}

export type TriggerType = 'CONTACT_CREATED' | 'LIST_JOINED' | 'TAG_ADDED';
export type AutomationStatus = 'DRAFT' | 'ACTIVE' | 'PAUSED';
export type RunStatus = 'RUNNING' | 'PAUSED' | 'COMPLETED' | 'CANCELLED' | 'FAILED';
export type StepType = 'SEND_EMAIL' | 'WAIT';

export interface AutomationStep {
  id?: string;
  type: StepType;
  templateId?: string | null;
  subject?: string | null;
  delayMinutes?: number | null;
}

export interface Automation {
  id: string;
  name: string;
  description: string | null;
  status: AutomationStatus;
  triggerType: TriggerType;
  triggerValue: string | null;
  senderId: string | null;
  steps: AutomationStep[];
  runStats: Record<RunStatus, number>;
  emailsSent?: number;
  createdAt: string;
  updatedAt: string;
}

export type AutomationInput = Pick<Automation, 'name' | 'description' | 'triggerType' | 'triggerValue'> & { senderId?: string | null } & {
  steps: AutomationStep[];
};

export interface AutomationRun {
  id: string;
  status: RunStatus;
  currentStep: number;
  nextRunAt: string | null;
  error: string | null;
  createdAt: string;
  completedAt: string | null;
  contact: { id: string; email: string; firstName: string | null; lastName: string | null };
}

export type MessageStatus = 'QUEUED' | 'SENDING' | 'SENT' | 'FAILED';

export interface EmailMessage {
  id: string;
  toEmail: string;
  subject: string;
  status: MessageStatus;
  error: string | null;
  sentAt: string | null;
  openedAt: string | null;
  clickedAt: string | null;
  openCount: number;
  clickCount: number;
  createdAt: string;
  campaign: { id: string; name: string } | null;
  scheduledFor?: string | null;
  automation: { id: string; name: string } | null;
}

export interface DashboardStats {
  contacts: { total: number; subscribed: number; unsubscribed: number };
  campaigns: { total: number; sent: number; scheduled: number; sending: number };
  automations: { active: number };
  emails: {
    sent: number;
    queued: number;
    failed: number;
    opened: number;
    clicked: number;
    openRate: number;
    clickRate: number;
  };
  series: { date: string; sent: number; opened: number; clicked: number }[];
  recentCampaigns: Campaign[];
}

export type SenderProvider = 'gmail' | 'outlook' | 'zoho' | 'sendgrid' | 'ses' | 'mailgun' | 'brevo' | 'postmark' | 'smtp';
export type SenderStatus = 'UNVERIFIED' | 'VERIFIED' | 'FAILED';

export interface Sender {
  id: string;
  label: string;
  provider: SenderProvider;
  fromName: string;
  fromEmail: string;
  replyTo: string | null;
  host: string;
  port: number;
  secure: boolean;
  username: string | null;
  hasPassword: boolean;
  isDefault: boolean;
  status: SenderStatus;
  lastError: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SenderInput {
  label: string;
  provider: SenderProvider;
  fromName: string;
  fromEmail: string;
  replyTo?: string | null;
  host: string;
  port: number;
  secure: boolean;
  username?: string | null;
  /** Leave empty on edit to keep the saved password. */
  password?: string;
}

export interface PreviewResult {
  subject: string;
  html: string;
  from: { name: string; address: string };
  to: { name: string; email: string };
  isSample: boolean;
}

export interface LibraryTemplate {
  key: string;
  name: string;
  category: string;
  description: string;
  subject: string;
  previewText: string;
  accent: string;
  layout: 'full' | 'boxed';
  /** Rendered with the sample contact, for display only. */
  previewHtml: string;
  previewSubject: string;
  html: string;
}

export interface AiGenerateInput {
  topic: string;
  description?: string;
  emailType?: 'newsletter' | 'promotion' | 'welcome' | 'announcement' | 'event' | 're-engagement' | 'follow-up' | 'other';
  tone?: 'friendly' | 'professional' | 'enthusiastic' | 'casual' | 'formal' | 'urgent';
  length?: 'short' | 'medium' | 'long';
  audience?: string;
  brandName?: string;
  brandColor?: string;
  ctaText?: string;
  ctaUrl?: string;
}

export interface AiDraft {
  name: string;
  subject: string;
  previewText: string;
  html: string;
}

/** An uploaded file (PDF, image, document, audio, video, zip). */
export interface Attachment {
  id: string;
  originalName: string;
  mimeType: string;
  size: number;
  createdAt: string;
  /** Public signed link: use it for images in the email body or download links. */
  url: string;
  isImage: boolean;
  usedBy?: { campaigns: number; templates: number };
}

/** Short form returned inside campaigns and templates. */
export type AttachmentRef = Pick<Attachment, 'id' | 'originalName' | 'mimeType' | 'size'>;
