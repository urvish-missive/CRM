export type Role = 'ADMIN' | 'MANAGER' | 'REP';
export type LifecycleStage =
  | 'NEW_LEAD'
  | 'NOT_CONTACTED'
  | 'CONTACTED'
  | 'FOLLOW_UP_PENDING'
  | 'RESPONDED'
  | 'INTERESTED'
  | 'MEETING_SCHEDULED'
  | 'PROPOSAL_SENT'
  | 'NEGOTIATION'
  | 'CONVERTED_WON'
  | 'NOT_INTERESTED'
  | 'NO_RESPONSE'
  | 'ON_HOLD'
  | 'LOST_NOT_CONVERTED'
  | 'DISQUALIFIED';
export type StageKind = 'OPEN' | 'WON' | 'LOST';
export type ActivityType = 'NOTE' | 'CALL' | 'MEETING' | 'EMAIL' | 'TASK' | 'LINKEDIN';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  createdAt: string;
}

export interface Workspace {
  id: string;
  name: string;
  currency: string;
}

export interface Session {
  user: User;
  workspace: Workspace;
}

export interface AuthResponse extends Session {
  token: string;
}

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Paginated<T, M extends PageMeta = PageMeta> {
  data: T[];
  meta: M;
}

export interface PageParams {
  page?: number;
  pageSize?: number;
  search?: string;
}

export interface UserSummary {
  id: string;
  name: string;
  email: string;
}

export interface Member extends UserSummary {
  role: Role;
  active: boolean;
  createdAt: string;
}

export interface Invite {
  id: string;
  email: string;
  role: Role;
  expiresAt: string;
  createdAt: string;
  invitedBy: { name: string } | null;
}

export interface CreatedInvite {
  id: string;
  email: string;
  role: Role;
  expiresAt: string;
  link: string;
}

export interface InviteInfo {
  email: string;
  role: Role;
  workspaceName: string;
}

export interface Stage {
  id: string;
  name: string;
  position: number;
  probability: number;
  kind: StageKind;
  dealCount?: number;
}

// ---- Companies ----

export interface Company {
  id: string;
  name: string;
  domain: string | null;
  industry: string | null;
  size: string | null;
  phone: string | null;
  city: string | null;
  country: string | null;
  notes: string | null;
  ownerId: string | null;
  owner: UserSummary | null;
  contactCount: number;
  dealCount: number;
  openDealValue: number;
  createdAt: string;
  updatedAt: string;
}

export interface CompanyInput {
  name: string;
  domain?: string | null;
  industry?: string | null;
  size?: string | null;
  phone?: string | null;
  city?: string | null;
  country?: string | null;
  notes?: string | null;
  ownerId?: string | null;
}

export interface Option {
  id: string;
  name: string;
}

// ---- Contacts ----

/** Where a contact is on LinkedIn with us. */
export type LinkedInStatus = 'NONE' | 'REQUESTED' | 'CONNECTED';

export interface Contact {
  id: string;
  firstName: string;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  jobTitle: string | null;
  lifecycle: LifecycleStage;
  source: string | null;
  linkedinUrl: string | null;
  linkedinStatus: LinkedInStatus;
  doNotContact: boolean;
  unsubscribedAt: string | null;
  notes: string | null;
  ownerId: string | null;
  owner: UserSummary | null;
  companyId: string | null;
  company: (Option & { country?: string | null }) | null;
  dealCount: number;
  createdAt: string;
  updatedAt: string;
  /** Sent with the contacts list and the contact page. */
  score?: LeadScore;
}

export interface LeadScore {
  /** 0-100 */
  value: number;
  level: 'hot' | 'warm' | 'cold';
  reasons: { label: string; points: number }[];
  lastTouchAt: string | null;
}

export type BoardLead = Pick<
  Contact,
  'id' | 'firstName' | 'lastName' | 'email' | 'phone' | 'jobTitle' | 'company' | 'lifecycle' | 'ownerId' | 'linkedinUrl' | 'linkedinStatus' | 'doNotContact' | 'source' | 'createdAt'
> & { score: LeadScore };

export interface BoardColumn {
  stage: LifecycleStage;
  count: number;
  leads: BoardLead[];
}

export interface AttentionData {
  quietDays: number;
  followUps: {
    total: number;
    items: {
      id: string;
      subject: string;
      dueAt: string;
      authorId: string | null;
      assigneeId: string | null;
      contact: { id: string; firstName: string; lastName: string | null };
      assignee: Option | null;
    }[];
  };
  hot: { total: number; items: BoardLead[] };
  quiet: { total: number; items: BoardLead[] };
}

export type AutomationTrigger =
  | 'LEAD_CREATED'
  | 'FORM_SUBMITTED'
  | 'OUTREACH_SENT'
  | 'EMAIL_OPENED'
  | 'EMAIL_CLICKED'
  | 'REPLIED'
  | 'LINKEDIN_CONNECTED'
  | 'STAGE_CHANGED'
  | 'NO_ACTIVITY';

export type AutomationAction =
  | { type: 'SET_STAGE'; stage: LifecycleStage }
  | { type: 'FOLLOW_UP'; subject: string; days: number }
  | { type: 'ADD_TO_CAMPAIGN'; campaignId: string }
  | { type: 'QUEUE_LINKEDIN'; kind: LinkedInKind; useAi: boolean; text: string }
  | { type: 'ASSIGN_OWNER'; ownerId: string }
  | { type: 'STOP_OUTREACH' };

export interface AutomationInput {
  name: string;
  enabled: boolean;
  trigger: AutomationTrigger;
  conditions: { stages: LifecycleStage[]; source: string; days: number };
  actions: AutomationAction[];
}

export interface Automation extends AutomationInput {
  id: string;
  createdBy: UserSummary | null;
  stats: { done: number; skipped: number; failed: number; waiting: number; lastRunAt: string | null };
}

export interface AutomationRun {
  id: string;
  status: 'PENDING' | 'RUNNING' | 'DONE' | 'SKIPPED' | 'FAILED';
  result: string | null;
  createdAt: string;
  automation: Option;
  contact: { id: string; firstName: string; lastName: string | null };
}

export interface ContactInput {
  firstName: string;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  jobTitle?: string | null;
  lifecycle?: LifecycleStage;
  source?: string | null;
  linkedinUrl?: string | null;
  linkedinStatus?: LinkedInStatus;
  doNotContact?: boolean;
  notes?: string | null;
  companyId?: string | null;
  ownerId?: string | null;
}

export interface ContactOption {
  id: string;
  firstName: string;
  lastName: string | null;
  email: string | null;
  companyId: string | null;
}

export type BulkContactAction =
  | { action: 'delete'; ids: string[] }
  | { action: 'setLifecycle'; ids: string[]; lifecycle: LifecycleStage }
  | { action: 'setOwner'; ids: string[]; ownerId: string | null };

export interface ImportResult {
  total: number;
  created: number;
  updated: number;
  /** Rows that named only a company: saved as companies. */
  companiesOnly: number;
  skipped: number;
  sheets: { name: string | null; rows: number }[];
  errors: { row: string; message: string }[];
  warnings: { row: string; message: string }[];
}

// ---- Deals ----

export interface Deal {
  id: string;
  title: string;
  value: number;
  expectedCloseDate: string | null;
  closedAt: string | null;
  lostReason: string | null;
  notes: string | null;
  stageId: string;
  stage: Pick<Stage, 'id' | 'name' | 'kind' | 'probability' | 'position'>;
  ownerId: string | null;
  owner: UserSummary | null;
  companyId: string | null;
  company: Option | null;
  contactId: string | null;
  contact: Pick<Contact, 'id' | 'firstName' | 'lastName' | 'email'> | null;
  createdAt: string;
  updatedAt: string;
}

export interface DealInput {
  title: string;
  value?: number;
  stageId?: string;
  expectedCloseDate?: string | null;
  companyId?: string | null;
  contactId?: string | null;
  ownerId?: string | null;
  lostReason?: string | null;
  notes?: string | null;
}

export interface BoardColumn extends Stage {
  totalValue: number;
  deals: Deal[];
}

export interface DealFilters {
  search?: string;
  ownerId?: string;
  companyId?: string;
  contactId?: string;
}

export type DealStatus = 'open' | 'won' | 'lost' | 'all';

// ---- Activities ----

export interface Activity {
  id: string;
  type: ActivityType;
  subject: string;
  body: string | null;
  dueAt: string | null;
  completedAt: string | null;
  authorId: string | null;
  author: UserSummary | null;
  assigneeId: string | null;
  assignee: UserSummary | null;
  contact: { id: string; firstName: string; lastName: string | null } | null;
  company: Option | null;
  deal: { id: string; title: string } | null;
  createdAt: string;
  updatedAt: string;
}

export interface ActivityInput {
  type: ActivityType;
  subject: string;
  body?: string | null;
  dueAt?: string | null;
  completed?: boolean;
  assigneeId?: string | null;
  contactId?: string | null;
  companyId?: string | null;
  dealId?: string | null;
}

export type DueBucket = 'overdue' | 'today' | 'upcoming' | 'nodate';

export interface ActivityQuery {
  page?: number;
  pageSize?: number;
  contactId?: string;
  companyId?: string;
  dealId?: string;
  assigneeId?: string;
  type?: ActivityType;
  status?: 'open' | 'done' | 'all';
  due?: DueBucket;
  todayStart?: string;
}

export type TaskSummary = Record<DueBucket, number>;

// ---- Dashboard ----

export type Period = 'week' | 'month' | 'quarter' | 'year' | 'custom';

export interface DashboardData {
  period: { name: Period; start: string; end: string };
  clients: {
    total: number;
    new: number;
    doNotContact: number;
    byLifecycle: { stage: LifecycleStage; count: number }[];
    bySource: { source: string; count: number }[];
  };
  email: { sent: number; opened: number; clicked: number; failed: number; replied: number; unsubscribed: number };
  linkedin: { ready: number; connectSent: number; messagesSent: number; notContacted: number; requested: number; connected: number };
  followUps: { overdue: number; today: number };
  campaigns: { id: string; name: string; contacts: number; sent: number; replied: number }[];
  weeks: { week: string; email: number; linkedin: number }[];
  team: { userId: string; name: string; active: boolean; contacts: number; emails: number; linkedin: number; activities: number }[];
}

// ---- Email & LinkedIn outreach ----

export type StepChannel = 'EMAIL' | 'LINKEDIN';
export type LinkedInKind = 'CONNECT' | 'MESSAGE';
export type CampaignStatus = 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'COMPLETED';
export type EnrollmentStatus = 'ACTIVE' | 'COMPLETED' | 'REPLIED' | 'STOPPED' | 'UNSUBSCRIBED' | 'FAILED';
export type OutreachStatus = 'DRAFTING' | 'READY' | 'SENT' | 'SKIPPED';

export interface SenderAccount {
  id: string;
  ownerId: string | null;
  owner: UserSummary | null;
  label: string;
  fromName: string;
  fromEmail: string;
  replyTo: string | null;
  host: string;
  port: number;
  secure: boolean;
  username: string | null;
  hasPassword: boolean;
  dailyLimit: number;
  sentToday: number;
  active: boolean;
  lastTestedAt: string | null;
  lastError: string | null;
}

export interface SenderInput {
  label: string;
  fromName: string;
  fromEmail: string;
  replyTo?: string | null;
  host: string;
  port: number;
  secure: boolean;
  username?: string | null;
  password?: string;
  dailyLimit: number;
  active?: boolean;
}

export interface MessageTemplate {
  id: string;
  name: string;
  channel: StepChannel;
  subject: string | null;
  body: string;
  createdById: string | null;
  createdBy: UserSummary | null;
  updatedAt: string;
}

export interface TemplateInput {
  name: string;
  channel: StepChannel;
  subject?: string | null;
  body: string;
}

export interface CampaignStep {
  id?: string;
  channel: StepChannel;
  linkedinKind: LinkedInKind | null;
  delayDays: number;
  subject: string | null;
  body: string;
  aiPersonalize: boolean;
  /** Files sent with an email step; inline images show inside the email. */
  attachments?: StepAttachment[] | null;
}

export interface StepAttachment {
  id: string;
  inline: boolean;
}

export interface AttachmentMeta {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  createdAt: string;
  uploadedById: string | null;
}

export interface CampaignStats {
  enrolled: number;
  active: number;
  completed: number;
  replied: number;
  stopped: number;
  unsubscribed: number;
  failed: number;
  sent: number;
  opened: number;
  clicked: number;
  linkedin: number;
}

export interface Campaign {
  id: string;
  name: string;
  status: CampaignStatus;
  aiBrief: string | null;
  ownerId: string | null;
  owner: UserSummary | null;
  senderId: string | null;
  sender: Pick<SenderAccount, 'id' | 'label' | 'fromName' | 'fromEmail' | 'active' | 'ownerId'> | null;
  steps: CampaignStep[];
  stats: CampaignStats;
  /** Sending window: ISO weekdays "1,2,3,4,5" (1 = Monday), minutes after midnight, time zone. */
  sendDays: string;
  sendFrom: number;
  sendTo: number;
  timezone: string;
  startAt: string | null;
  startedAt: string | null;
  createdAt: string;
}

export interface Enrollment {
  id: string;
  status: EnrollmentStatus;
  stepIndex: number;
  nextRunAt: string | null;
  lastError: string | null;
  createdAt: string;
  contact: Pick<Contact, 'id' | 'firstName' | 'lastName' | 'email' | 'jobTitle' | 'linkedinUrl' | 'unsubscribedAt'> & { company: Option | null };
  lastEmail: { id: string; sentAt: string; openedAt: string | null; clickedAt: string | null; status: 'SENT' | 'FAILED' } | null;
}

export interface CampaignDetail extends Campaign {
  enrollments: Paginated<Enrollment>;
}

export interface CampaignInput {
  name: string;
  senderId?: string | null;
  aiBrief?: string | null;
  steps?: Omit<CampaignStep, 'id'>[];
  sendDays?: string;
  sendFrom?: number;
  sendTo?: number;
  timezone?: string;
  startAt?: string | null;
}

export interface ContactSelection {
  contactIds?: string[];
  filter?: { search?: string; lifecycle?: LifecycleStage; ownerId?: string; companyId?: string; linkedinStatus?: LinkedInStatus };
}

export interface LinkedInItem {
  id: string;
  kind: LinkedInKind;
  status: OutreachStatus;
  message: string;
  aiPrompt: string | null;
  error: string | null;
  sentAt: string | null;
  createdAt: string;
  assigneeId: string | null;
  assignee: UserSummary | null;
  campaign: Option | null;
  contact: Pick<Contact, 'id' | 'firstName' | 'lastName' | 'jobTitle' | 'linkedinUrl' | 'ownerId' | 'linkedinStatus' | 'doNotContact'> & {
    company: Option | null;
  };
}

export interface LinkedInBulkInput extends ContactSelection {
  kind: LinkedInKind;
  message: string;
  useAi: boolean;
  aiInstructions?: string | null;
  assigneeId?: string | null;
}

export interface LinkedInBulkResult {
  matched: number;
  queued: number;
  noLinkedIn: number;
  doNotContact: number;
  alreadyConnected: number;
  notYours: number;
  alreadyQueued: number;
  tooLong: number;
}

export interface AiWriteInput {
  contactId: string;
  channel: StepChannel;
  linkedinKind?: LinkedInKind | null;
  goal?: string | null;
  tone?: string | null;
  instructions?: string | null;
  dealId?: string | null;
}
