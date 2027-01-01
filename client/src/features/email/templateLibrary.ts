import type { StepChannel } from '@/types';

/**
 * Ready-made texts that ship with the app. {{firstName}} etc. are filled in per contact.
 * Text in [[double brackets]] is yours to replace: a campaign will not start while any is left.
 */
export interface LibraryTemplate {
  key: string;
  name: string;
  category: 'Cold outreach' | 'Follow-up' | 'Events' | 'Meetings' | 'Re-engage';
  channel: StepChannel;
  subject: string | null;
  body: string;
}

export const PLACEHOLDER_RE = /\[\[[^\]]{1,80}\]\]/g;
export const placeholdersIn = (...texts: (string | null | undefined)[]) => [
  ...new Set(texts.flatMap((t) => (t ? (t.match(PLACEHOLDER_RE) ?? []) : []))),
];

export const templateLibrary: LibraryTemplate[] = [
  // ---- Cold outreach
  {
    key: 'cold-problem',
    name: 'Cold intro: problem first',
    category: 'Cold outreach',
    channel: 'EMAIL',
    subject: 'quick question about {{company|your team}}',
    body: `Hi {{firstName|there}},

Most [[job title of your buyer, e.g. heads of sales]] I speak with tell me [[the problem you solve, in their words]].

We help companies like {{company|yours}} [[the result you deliver]], usually within [[time frame]].

Worth a 15-minute call to see if it fits?

{{senderName}}`,
  },
  {
    key: 'cold-short',
    name: 'Cold intro: three lines',
    category: 'Cold outreach',
    channel: 'EMAIL',
    subject: '{{firstName}}, idea for {{company|you}}',
    body: `Hi {{firstName|there}},

[[One line on what you do and for whom]].

[[One line of proof: a client result or number]].

Open to a short chat next week?

{{senderName}}`,
  },
  {
    key: 'cold-case-study',
    name: 'Cold intro: case study',
    category: 'Cold outreach',
    channel: 'EMAIL',
    subject: 'how [[similar company]] [[achieved result]]',
    body: `Hi {{firstName|there}},

[[Similar company]] was dealing with [[their problem]]. After working with us they [[measurable result]].

I think {{company|your team}} could see something similar. Happy to share how we did it in a quick call.

Would [[day]] or [[day]] work?

{{senderName}}`,
  },
  // ---- Follow-up
  {
    key: 'fu-bump',
    name: 'Follow-up: gentle bump',
    category: 'Follow-up',
    channel: 'EMAIL',
    subject: 'Re: quick question about {{company|your team}}',
    body: `Hi {{firstName|there}},

Just bringing this back to the top of your inbox. Is [[the problem you solve]] something you're looking at this quarter?

{{senderName}}`,
  },
  {
    key: 'fu-value',
    name: 'Follow-up: add value',
    category: 'Follow-up',
    channel: 'EMAIL',
    subject: 'thought this might help, {{firstName}}',
    body: `Hi {{firstName|there}},

I came across [[a useful resource, stat or idea]] and thought of {{company|you}}.

The short version: [[one-line takeaway]].

If it's useful, I'm happy to walk you through how other [[industry]] teams apply it.

{{senderName}}`,
  },
  {
    key: 'fu-breakup',
    name: 'Follow-up: last email',
    category: 'Follow-up',
    channel: 'EMAIL',
    subject: 'should I close your file?',
    body: `Hi {{firstName|there}},

I haven't heard back, so I'll assume the timing isn't right and stop reaching out.

If [[the problem you solve]] becomes a priority later, just reply to this email and I'll pick it up.

All the best,
{{senderName}}`,
  },
  // ---- Events
  {
    key: 'event-met',
    name: 'Event: great to meet you',
    category: 'Events',
    channel: 'EMAIL',
    subject: 'great meeting you at [[event name]]',
    body: `Hi {{firstName|there}},

It was good to connect at [[event name]]. I enjoyed hearing about what {{company|your team}} is working on.

As promised, here's [[what you promised: deck, link, pricing]].

Would a 20-minute call next week be useful to go deeper?

{{senderName}}`,
  },
  {
    key: 'event-missed',
    name: 'Event: sorry we missed you',
    category: 'Events',
    channel: 'EMAIL',
    subject: 'missed you at [[event name]]',
    body: `Hi {{firstName|there}},

I saw {{company|your team}} was at [[event name]] but we didn't get a chance to talk.

We work with [[type of company]] on [[what you do]]. If that's relevant for you, I'd be glad to set up a short call.

{{senderName}}`,
  },
  // ---- Meetings
  {
    key: 'meet-request',
    name: 'Meeting request',
    category: 'Meetings',
    channel: 'EMAIL',
    subject: '15 minutes next week?',
    body: `Hi {{firstName|there}},

Could we find 15 minutes next week? I'd like to show you how [[what you do]] could work for {{company|your team}}.

You can pick a time here: [[booking link]]. Or reply with a time that suits you.

{{senderName}}`,
  },
  {
    key: 'meet-thanks',
    name: 'Thanks after a meeting',
    category: 'Meetings',
    channel: 'EMAIL',
    subject: 'thanks for your time today, {{firstName}}',
    body: `Hi {{firstName|there}},

Thanks for the conversation today. A quick recap:

- [[Their main goal]]
- [[What we agreed]]
- Next step: [[next step and date]]

Let me know if I missed anything.

{{senderName}}`,
  },
  // ---- Re-engage
  {
    key: 're-holiday',
    name: 'Reconnect after a break',
    category: 'Re-engage',
    channel: 'EMAIL',
    subject: 'picking this back up',
    body: `Hi {{firstName|there}},

Hope you had a good break. Before it, we talked about [[topic]].

Is now a better time to look at it again? I can send over a couple of times for a short call.

{{senderName}}`,
  },
  {
    key: 're-cold-lead',
    name: 'Re-engage a quiet lead',
    category: 'Re-engage',
    channel: 'EMAIL',
    subject: 'anything changed at {{company|your end}}?',
    body: `Hi {{firstName|there}},

It's been a while since we last spoke. Since then we've [[what's new: feature, result, offer]].

Has anything changed on your side around [[topic]]?

{{senderName}}`,
  },
];
