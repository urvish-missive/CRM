import { lifecycleLabels } from '@/lib/utils';
import type { AutomationAction, AutomationInput, AutomationTrigger } from '@/types';

export const triggers: Record<AutomationTrigger, { label: string; hint: string }> = {
  LEAD_CREATED: { label: 'A new lead is added', hint: 'By hand or from a website form. File imports do not count, so a big list never sets off hundreds of actions.' },
  FORM_SUBMITTED: { label: 'A form is filled in', hint: 'Your website form, or LinkedIn Lead Gen Forms sent through Zapier or Make.' },
  OUTREACH_SENT: { label: 'A first message goes out', hint: 'A campaign email is sent, or you mark a LinkedIn message as sent.' },
  EMAIL_OPENED: { label: 'They open an email', hint: 'The first time only. Some mail apps open emails by themselves, so a click is a stronger sign.' },
  EMAIL_CLICKED: { label: 'They click a link in an email', hint: 'The first time only.' },
  REPLIED: { label: 'They reply', hint: 'When someone presses "They replied" on the contact, campaign or LinkedIn page.' },
  LINKEDIN_CONNECTED: { label: 'They connect on LinkedIn', hint: 'When you press "They accepted", or sync your connections on the LinkedIn page.' },
  STAGE_CHANGED: { label: 'Their stage changes', hint: 'When someone on the team moves them to one of the stages below.' },
  NO_ACTIVITY: { label: 'Nobody has been in touch for a while', hint: 'No email, LinkedIn message, call, meeting or finished follow-up. At most 25 leads per day for each rule.' },
};

export const actionLabels: Record<AutomationAction['type'], string> = {
  SET_STAGE: 'Change the stage',
  FOLLOW_UP: 'Add a follow-up',
  ADD_TO_CAMPAIGN: 'Add to a campaign',
  QUEUE_LINKEDIN: 'Prepare a LinkedIn message',
  ASSIGN_OWNER: 'Assign to a teammate',
  STOP_OUTREACH: 'Stop all outreach',
};

export const newAction = (type: AutomationAction['type']): AutomationAction => {
  switch (type) {
    case 'SET_STAGE':
      return { type, stage: 'CONTACTED' };
    case 'FOLLOW_UP':
      return { type, subject: '', days: 0 };
    case 'ADD_TO_CAMPAIGN':
      return { type, campaignId: '' };
    case 'QUEUE_LINKEDIN':
      return { type, kind: 'MESSAGE', useAi: false, text: '' };
    case 'ASSIGN_OWNER':
      return { type, ownerId: '' };
    case 'STOP_OUTREACH':
      return { type };
  }
};

export const inDays = (n: number) => (n === 0 ? 'today' : n === 1 ? 'in 1 day' : `in ${n} days`);

export function describeAction(a: AutomationAction, names: { campaign: (id: string) => string; user: (id: string) => string }) {
  switch (a.type) {
    case 'SET_STAGE':
      return `Move to ${lifecycleLabels[a.stage]}`;
    case 'FOLLOW_UP':
      return `Follow-up ${inDays(a.days)}: ${a.subject}`;
    case 'ADD_TO_CAMPAIGN':
      return `Add to campaign "${names.campaign(a.campaignId)}"`;
    case 'QUEUE_LINKEDIN':
      return `Prepare a LinkedIn ${a.kind === 'CONNECT' ? 'connection note' : 'message'}${a.useAi ? ' with AI' : ''}`;
    case 'ASSIGN_OWNER':
      return `Assign to ${names.user(a.ownerId)}`;
    case 'STOP_OUTREACH':
      return 'Stop campaigns and queued LinkedIn messages';
  }
}

const rule = (name: string, trigger: AutomationTrigger, actions: AutomationAction[], conditions: Partial<AutomationInput['conditions']> = {}): AutomationInput => ({
  name,
  enabled: true,
  trigger,
  conditions: { stages: [], source: '', days: 14, ...conditions },
  actions,
});

/** Ready-made rules: open one, change it if needed, save. */
export const recipes: { about: string; rule: AutomationInput }[] = [
  {
    about: 'Keeps the stage right without anyone updating it.',
    rule: rule('Mark as contacted', 'OUTREACH_SENT', [{ type: 'SET_STAGE', stage: 'CONTACTED' }], { stages: ['NEW_LEAD', 'NOT_CONTACTED'] }),
  },
  {
    about: 'Someone who asks through your website gets an answer the same day.',
    rule: rule('Answer website leads', 'FORM_SUBMITTED', [{ type: 'FOLLOW_UP', subject: 'Reply to their website enquiry', days: 0 }]),
  },
  {
    about: 'A reply moves the lead forward and puts it on your list for today.',
    rule: rule('Handle replies', 'REPLIED', [
      { type: 'SET_STAGE', stage: 'RESPONDED' },
      { type: 'FOLLOW_UP', subject: 'Answer their reply', days: 0 },
    ]),
  },
  {
    about: 'A click shows interest, so get in touch while it is fresh.',
    rule: rule('Follow up on clicks', 'EMAIL_CLICKED', [{ type: 'FOLLOW_UP', subject: 'They clicked your link: call or message them', days: 1 }]),
  },
  {
    about: 'Has a first message ready to send as soon as they accept.',
    rule: rule('Message new connections', 'LINKEDIN_CONNECTED', [
      { type: 'QUEUE_LINKEDIN', kind: 'MESSAGE', useAi: false, text: "Hi {{firstName|there}}, thanks for connecting! I'd love to hear what you're working on at the moment." },
    ]),
  },
  {
    about: 'Stops everything when a lead says no or is closed.',
    rule: rule('Stop when closed', 'STAGE_CHANGED', [{ type: 'STOP_OUTREACH' }], { stages: ['NOT_INTERESTED', 'LOST_NOT_CONVERTED', 'DISQUALIFIED', 'CONVERTED_WON'] }),
  },
  {
    about: 'Moves silent leads aside so your list stays honest.',
    rule: rule('Mark as no response', 'NO_ACTIVITY', [{ type: 'SET_STAGE', stage: 'NO_RESPONSE' }], { stages: ['CONTACTED', 'FOLLOW_UP_PENDING'], days: 21 }),
  },
];
