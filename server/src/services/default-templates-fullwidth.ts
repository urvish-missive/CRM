import type { DefaultTemplate } from './default-templates.js';

/**
 * Full-width ("edge to edge") professional designs.
 *
 * Every section is a band spanning the whole window (no outer card, border or grey gutters), with
 * text in a centred 640px column. The look is deliberately restrained: white and light-grey
 * sections, one dark band for the hero, a single accent colour per template, square-ish buttons,
 * no emoji and no gradients, so they read as corporate and render the same in Outlook.
 */

const FONT = "'Helvetica Neue',Helvetica,Arial,sans-serif";

interface Theme {
  /** Dark band behind the hero/header. */
  dark: string;
  /** The one accent colour: buttons, labels, links. */
  accent: string;
  /** Text on the dark band. */
  onDark: string;
  /** Secondary text on the dark band. */
  onDarkMuted: string;
}

const INK = '#0f172a';
const BODY = '#334155';
const MUTED = '#64748b';
const LINE = '#e2e8f0';
const SOFT = '#f8fafc';

/** A full-width band; `inner` sits in a centred column (max 640px). */
const band = (bg: string, inner: string, pad = '48px 32px', borderBottom = false) => `
<tr><td align="center" style="background:${bg};padding:${pad};${borderBottom ? `border-bottom:1px solid ${LINE};` : ''}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;"><tr><td style="font-family:${FONT};">
${inner}
</td></tr></table>
</td></tr>`;

const doc = (rows: string[]) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<title></title>
</head>
<body style="margin:0;padding:0;background:#ffffff;-webkit-text-size-adjust:100%;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;background:#ffffff;">
${rows.join('')}
</table>
</body>
</html>`;

/** Logo on the left, a short label or link on the right. */
const masthead = (t: Theme, right = 'View in browser', onDark = true) =>
  band(
    onDark ? t.dark : '#ffffff',
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="font-family:${FONT};font-size:17px;font-weight:bold;letter-spacing:.5px;color:${onDark ? t.onDark : INK};">Your Company</td>
<td align="right" style="font-family:${FONT};font-size:12px;color:${onDark ? t.onDarkMuted : MUTED};">${right}</td>
</tr></table>`,
    '22px 32px',
    !onDark,
  );

const eyebrow = (text: string, color: string) =>
  `<div style="font-size:12px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;color:${color};margin:0 0 12px;">${text}</div>`;

const h1 = (text: string, color: string, align: 'left' | 'center' = 'left') =>
  `<h1 style="margin:0 0 16px;font-family:${FONT};font-size:34px;line-height:42px;font-weight:bold;letter-spacing:-.3px;color:${color};text-align:${align};">${text}</h1>`;

const h2 = (text: string, color = INK, align: 'left' | 'center' = 'left') =>
  `<h2 style="margin:0 0 12px;font-family:${FONT};font-size:22px;line-height:30px;font-weight:bold;color:${color};text-align:${align};">${text}</h2>`;

const p = (text: string, color = BODY, align: 'left' | 'center' = 'left', size = 16) =>
  `<p style="margin:0 0 16px;font-family:${FONT};font-size:${size}px;line-height:${Math.round(size * 1.6)}px;color:${color};text-align:${align};">${text}</p>`;

/** Solid button with slightly rounded corners. */
const btn = (label: string, href: string, bg: string, color = '#ffffff', align: 'left' | 'center' = 'left') => `
<table role="presentation" cellpadding="0" cellspacing="0" ${align === 'center' ? 'align="center"' : ''} style="margin:8px ${align === 'center' ? 'auto' : '0'} 0;"><tr>
<td style="background:${bg};border-radius:6px;">
<a href="${href}" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:15px;font-weight:bold;color:${color};text-decoration:none;border-radius:6px;">${label}</a>
</td></tr></table>`;

/** Plain text link with an arrow. */
const link = (label: string, href: string, color: string) =>
  `<a href="${href}" style="font-family:${FONT};font-size:15px;font-weight:bold;color:${color};text-decoration:none;">${label} &rarr;</a>`;

const cols = (cells: string[], gap = 16) => {
  const w = Math.floor(100 / cells.length);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cells
    .map((c, i) => `<td width="${w}%" valign="top" style="padding:0 ${i === cells.length - 1 ? 0 : gap / 2}px 0 ${i === 0 ? 0 : gap / 2}px;">${c}</td>`)
    .join('')}</tr></table>`;
};

/** A feature/fact block: small accent rule, title, text. */
const feature = (accent: string, title: string, text: string) => `
<div style="width:28px;height:3px;background:${accent};margin:0 0 14px;font-size:0;line-height:0;">&nbsp;</div>
<div style="font-family:${FONT};font-size:16px;font-weight:bold;color:${INK};margin:0 0 6px;">${title}</div>
<div style="font-family:${FONT};font-size:14px;line-height:22px;color:${MUTED};">${text}</div>`;

/** Large number + label. */
const stat = (value: string, label: string, color = INK) => `
<div style="font-family:${FONT};font-size:30px;line-height:36px;font-weight:bold;color:${color};">${value}</div>
<div style="font-family:${FONT};font-size:13px;color:${MUTED};margin-top:4px;">${label}</div>`;

/** Numbered step row. */
const step = (n: number, accent: string, title: string, text: string) => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;"><tr>
<td width="44" valign="top"><div style="width:32px;height:32px;line-height:32px;border-radius:50%;background:${accent};color:#ffffff;text-align:center;font-family:${FONT};font-size:14px;font-weight:bold;">${n}</div></td>
<td valign="top" style="font-family:${FONT};">
<div style="font-size:16px;font-weight:bold;color:${INK};margin:5px 0 4px;">${title}</div>
<div style="font-size:14px;line-height:22px;color:${MUTED};">${text}</div>
</td></tr></table>`;

const rule = `<div style="height:1px;background:${LINE};margin:28px 0;font-size:0;line-height:0;">&nbsp;</div>`;

const image = (src: string, alt: string) =>
  `<img src="${src}" width="640" alt="${alt}" style="display:block;width:100%;max-width:640px;height:auto;border:0;">`;

const footer = (accent: string) =>
  band(
    SOFT,
    `<div style="text-align:center;font-family:${FONT};font-size:12px;line-height:20px;color:${MUTED};">
<div style="font-size:14px;font-weight:bold;color:${INK};margin-bottom:6px;">Your Company</div>
123 Market Street, Suite 400, San Francisco, CA<br>
You are receiving this email because you subscribed to updates from Your Company.<br>
<a href="{{unsubscribeUrl}}" style="color:${accent};text-decoration:underline;">Unsubscribe</a> &nbsp;&middot;&nbsp; &copy; {{year}} Your Company
</div>`,
    '32px 32px 40px',
  );

// One theme per template: a dark hero band and a single accent.
const NAVY: Theme = { dark: '#0b1f3a', accent: '#2563eb', onDark: '#ffffff', onDarkMuted: '#94a3b8' };
const CHARCOAL: Theme = { dark: '#111827', accent: '#b91c1c', onDark: '#ffffff', onDarkMuted: '#9ca3af' };
const SLATE: Theme = { dark: '#1e293b', accent: '#0f766e', onDark: '#ffffff', onDarkMuted: '#94a3b8' };
const INK_GOLD: Theme = { dark: '#0a0a0a', accent: '#a16207', onDark: '#ffffff', onDarkMuted: '#a3a3a3' };
const MIDNIGHT: Theme = { dark: '#172554', accent: '#1d4ed8', onDark: '#ffffff', onDarkMuted: '#93c5fd' };
const FOREST: Theme = { dark: '#14352a', accent: '#15803d', onDark: '#ffffff', onDarkMuted: '#a7c4b5' };
const PLUM: Theme = { dark: '#1e1b4b', accent: '#4f46e5', onDark: '#ffffff', onDarkMuted: '#a5b4fc' };
const ESPRESSO: Theme = { dark: '#2b1d16', accent: '#9a3412', onDark: '#ffffff', onDarkMuted: '#c8b5a6' };

export const FULL_WIDTH_TEMPLATES: DefaultTemplate[] = [
  {
    key: 'fw-neon-launch',
    name: 'Product launch',
    category: 'Announcement',
    layout: 'full',
    description: 'Navy hero, product image and a three-column feature row.',
    subject: 'Introducing the new Product, {{firstName}}',
    previewText: 'Faster, more secure, and built around how your team works.',
    accent: NAVY.accent,
    html: doc([
      masthead(NAVY),
      band(
        NAVY.dark,
        `${eyebrow('New release', '#60a5fa')}
${h1('Meet the new Product', NAVY.onDark)}
${p('Hi {{firstName}}, we rebuilt the platform from the ground up. It is faster, more secure and designed around the way your team actually works.', '#cbd5e1', 'left', 17)}
${btn('Explore the release', 'https://example.com/launch', NAVY.accent)}`,
        '40px 32px 56px',
      ),
      band(SOFT, image('https://placehold.co/1280x640/e2e8f0/475569?text=Product+overview', 'Product overview'), '0 32px'),
      band(
        '#ffffff',
        `${h2('What’s new')}
${p('Three improvements our customers asked for most.', MUTED)}
<div style="height:12px;"></div>
${cols([
  feature(NAVY.accent, 'Twice as fast', 'Pages and reports load in under a second, even on large accounts.'),
  feature(NAVY.accent, 'Secure by default', 'Encryption at rest and in transit, with SSO on every plan.'),
  feature(NAVY.accent, 'Connected', 'Native integrations with the tools your team already uses.'),
])}`,
      ),
      band('#ffffff', `${rule}${p('Questions about the release? Reply to this email and our team will get back to you.', MUTED)}`, '0 32px 32px'),
      footer(NAVY.accent),
    ]),
  },
  {
    key: 'fw-flash-sale',
    name: 'Limited-time offer',
    category: 'Promotion',
    layout: 'full',
    description: 'Charcoal hero with a clear discount, coupon code and terms.',
    subject: '{{firstName}}, 30% off ends this Friday',
    previewText: 'Use code SAVE30 at checkout. Offer ends Friday at midnight.',
    accent: CHARCOAL.accent,
    html: doc([
      masthead(CHARCOAL, 'Limited-time offer'),
      band(
        CHARCOAL.dark,
        `<div style="text-align:center;">
${eyebrow('Ends Friday', '#f87171')}
<div style="font-family:${FONT};font-size:64px;line-height:70px;font-weight:bold;color:#ffffff;letter-spacing:-1px;">30% off</div>
${p('Hi {{firstName}}, for this week only, save 30% on all annual plans.', '#d1d5db', 'center', 17)}
</div>`,
        '48px 32px',
      ),
      band(
        '#ffffff',
        `<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:0 auto;"><tr>
<td style="border:1px dashed #9ca3af;border-radius:6px;padding:16px 36px;text-align:center;font-family:${FONT};">
<div style="font-size:12px;letter-spacing:1px;text-transform:uppercase;color:${MUTED};">Your code</div>
<div style="font-size:26px;font-weight:bold;letter-spacing:4px;color:${INK};margin-top:4px;">SAVE30</div>
</td></tr></table>
${btn('Claim my discount', 'https://example.com/offer', CHARCOAL.accent, '#ffffff', 'center')}
<div style="height:28px;"></div>
${cols([
  feature(CHARCOAL.accent, 'All annual plans', 'Applies to every tier, new or upgraded.'),
  feature(CHARCOAL.accent, '30-day guarantee', 'Full refund if it isn’t right for you.'),
  feature(CHARCOAL.accent, 'Locked-in price', 'Keep the rate when you renew.'),
])}`,
      ),
      band(SOFT, p('Offer valid until Friday 23:59 local time. Cannot be combined with other discounts.', MUTED, 'center', 13), '20px 32px', false),
      footer(CHARCOAL.accent),
    ]),
  },
  {
    key: 'fw-summer',
    name: 'Product showcase',
    category: 'Promotion',
    layout: 'full',
    description: 'Clean white layout with hero image and a three-product grid.',
    subject: 'New arrivals selected for you, {{firstName}}',
    previewText: 'This season’s collection is here, with free delivery this week.',
    accent: SLATE.accent,
    html: doc([
      masthead(SLATE, 'Shop &nbsp;·&nbsp; New &nbsp;·&nbsp; Sale', false),
      band(
        '#ffffff',
        `<div style="text-align:center;">
${eyebrow('New season', SLATE.accent)}
${h1('The new collection', INK, 'center')}
${p('Hi {{firstName}}, thoughtfully designed essentials, now available online and in store.', BODY, 'center', 17)}
${btn('Shop the collection', 'https://example.com/collection', SLATE.dark, '#ffffff', 'center')}
</div>`,
        '48px 32px 40px',
      ),
      band('#ffffff', image('https://placehold.co/1280x620/e2e8f0/475569?text=Collection', 'The new collection'), '0 32px'),
      band(
        '#ffffff',
        `${h2('Bestsellers', INK, 'center')}
<div style="height:12px;"></div>
${cols(
  [
    ['Linen shirt', '$68'],
    ['Leather tote', '$145'],
    ['Wool overshirt', '$120'],
  ].map(
    ([name, price]) => `<img src="https://placehold.co/400x400/f1f5f9/64748b?text=${encodeURIComponent(name!)}" width="100%" alt="${name}" style="display:block;width:100%;height:auto;border:0;">
<div style="font-family:${FONT};font-size:15px;font-weight:bold;color:${INK};margin:12px 0 2px;">${name}</div>
<div style="font-family:${FONT};font-size:14px;color:${MUTED};">${price}</div>`,
  ),
)}`,
      ),
      band(SOFT, p('Free delivery and returns on all orders this week.', BODY, 'center', 15), '22px 32px'),
      footer(SLATE.accent),
    ]),
  },
  {
    key: 'fw-black-friday',
    name: 'Black Friday',
    category: 'Promotion',
    layout: 'full',
    description: 'Black and white with a single gold accent and tiered savings.',
    subject: 'Black Friday: our best pricing of the year',
    previewText: 'Save up to 40% through Monday, {{firstName}}.',
    accent: INK_GOLD.accent,
    html: doc([
      masthead(INK_GOLD, 'Black Friday'),
      band(
        INK_GOLD.dark,
        `<div style="text-align:center;">
${eyebrow('Friday to Monday', '#ca8a04')}
${h1('Black Friday', '#ffffff', 'center')}
${p('Hi {{firstName}}, our best pricing of the year is now live. The more you order, the more you save.', '#d4d4d4', 'center', 17)}
</div>`,
        '48px 32px 40px',
      ),
      band(
        INK_GOLD.dark,
        cols([
          stat('20%', 'Orders over $50', '#ffffff'),
          stat('30%', 'Orders over $100', '#ffffff'),
          stat('40%', 'Orders over $200', '#ca8a04'),
        ]).replace(/<td width/g, '<td align="center" width'),
        '8px 32px 48px',
      ),
      band(
        '#ffffff',
        `<div style="text-align:center;">
${p('Discounts are applied automatically at checkout. No code needed.', BODY, 'center')}
${btn('Shop Black Friday', 'https://example.com/black-friday', INK_GOLD.dark, '#ffffff', 'center')}
</div>`,
      ),
      band(SOFT, p('Offer ends Monday at 23:59. While stocks last.', MUTED, 'center', 13), '20px 32px'),
      footer(INK_GOLD.accent),
    ]),
  },
  {
    key: 'fw-webinar',
    name: 'Webinar invitation',
    category: 'Event',
    layout: 'full',
    description: 'Midnight-blue hero, event details strip, agenda and speakers.',
    subject: 'Invitation: live session on Thursday, {{firstName}}',
    previewText: 'A 45-minute session with practical takeaways and live Q&A.',
    accent: MIDNIGHT.accent,
    html: doc([
      masthead(MIDNIGHT, 'Live webinar'),
      band(
        MIDNIGHT.dark,
        `${eyebrow('Free live session', '#93c5fd')}
${h1('Growing your audience in 30 days', '#ffffff')}
${p('Hi {{firstName}}, join our team for a practical 45-minute session on the approach our most successful customers use, followed by live Q&amp;A.', '#cbd5e1', 'left', 17)}
${btn('Register now', 'https://example.com/webinar', '#ffffff', MIDNIGHT.dark)}`,
        '40px 32px 56px',
      ),
      band(
        SOFT,
        cols([
          stat('Thu 14 Jan', 'Date'),
          stat('4:00 PM', 'GMT, 45 minutes'),
          stat('Online', 'Link sent on registration'),
        ]).replace(/font-size:30px;line-height:36px/g, 'font-size:18px;line-height:24px'),
        '28px 32px',
        true,
      ),
      band(
        '#ffffff',
        `${h2('Agenda')}
${step(1, MIDNIGHT.accent, 'The three metrics that matter', 'How to measure growth without drowning in dashboards.')}
${step(2, MIDNIGHT.accent, 'A real campaign, step by step', 'A walkthrough of a campaign that grew a list by 40%.')}
${step(3, MIDNIGHT.accent, 'Live Q&amp;A', 'Bring your questions for our team.')}
${rule}
${h2('Speakers')}
${cols([
  feature(MIDNIGHT.accent, 'Alex Rivera', 'Head of Growth'),
  feature(MIDNIGHT.accent, 'Sam Okafor', 'Customer Success Lead'),
])}
<div style="height:20px;"></div>
${p('Can’t attend live? Register anyway and we’ll send you the recording.', MUTED, 'left', 14)}`,
      ),
      footer(MIDNIGHT.accent),
    ]),
  },
  {
    key: 'fw-welcome-steps',
    name: 'Welcome & onboarding',
    category: 'Onboarding',
    layout: 'full',
    description: 'Calm welcome with three numbered setup steps and support info.',
    subject: 'Welcome to Your Company, {{firstName}}',
    previewText: 'Three steps to get your account set up.',
    accent: SLATE.accent,
    html: doc([
      masthead(SLATE, 'Getting started', false),
      band(
        SOFT,
        `${eyebrow('Welcome', SLATE.accent)}
${h1('Welcome aboard, {{firstName}}', INK)}
${p('Thank you for joining{{#if company}} with the {{company}} team{{/if}}. Your account is ready. Here’s how to get the most out of it in your first week.', BODY, 'left', 17)}`,
        '48px 32px',
        true,
      ),
      band(
        '#ffffff',
        `${step(1, SLATE.accent, 'Complete your profile', 'Add your details so your team can find and recognise you.')}
${step(2, SLATE.accent, 'Import your contacts', 'Upload a CSV file or connect a tool you already use.')}
${step(3, SLATE.accent, 'Send your first campaign', 'Choose a template, personalise it and send it to a test list.')}
${btn('Go to your dashboard', 'https://example.com/start', SLATE.accent)}`,
      ),
      band(
        SOFT,
        cols([
          feature(SLATE.accent, 'Help centre', 'Guides and answers to common questions.'),
          feature(SLATE.accent, 'Talk to us', 'Reply to this email. We answer within one business day.'),
        ]),
        '36px 32px',
      ),
      footer(SLATE.accent),
    ]),
  },
  {
    key: 'fw-magazine',
    name: 'Editorial newsletter',
    category: 'Newsletter',
    layout: 'full',
    description: 'Clean editorial layout: masthead, cover story and article list.',
    subject: 'The Weekly: three articles worth your time',
    previewText: 'This week: consistency, inbox hygiene, and a customer story.',
    accent: NAVY.accent,
    html: doc([
      band(
        '#ffffff',
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="font-family:Georgia,'Times New Roman',serif;font-size:28px;font-weight:bold;color:${INK};">The Weekly</td>
<td align="right" style="font-family:${FONT};font-size:12px;color:${MUTED};">Issue 42 &middot; {{year}}</td>
</tr></table>`,
        '28px 32px',
        true,
      ),
      band(
        '#ffffff',
        `${p('Hi {{firstName}}, here is what our team has been reading and writing this week.', BODY)}
${image('https://placehold.co/1280x620/e2e8f0/475569?text=Cover+story', 'Cover story')}
<div style="height:24px;"></div>
${eyebrow('Cover story', NAVY.accent)}
<h2 style="margin:0 0 10px;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:34px;color:${INK};">The small habit that doubles your results</h2>
${p('Why consistency beats intensity, with data from more than 2,000 teams.', MUTED)}
${link('Read the article', 'https://example.com/blog/cover', NAVY.accent)}`,
        '36px 32px 8px',
      ),
      band(
        '#ffffff',
        [
          ['How-to', 'Five fixes for a cluttered inbox', 'Practical changes you can make in under ten minutes.', 'https://example.com/blog/2'],
          ['Customer story', 'How a four-person team saved ten hours a week', 'Their exact setup, step by step.', 'https://example.com/blog/3'],
          ['From the team', 'What we learned shipping 40 releases this year', 'A candid look at our process.', 'https://example.com/blog/4'],
        ]
          .map(
            ([tag, title, text, href]) => `${rule}${eyebrow(tag!, MUTED)}
<div style="font-family:Georgia,'Times New Roman',serif;font-size:20px;line-height:28px;font-weight:bold;color:${INK};margin:0 0 6px;">${title}</div>
${p(text!, MUTED, 'left', 15)}
${link('Read', href!, NAVY.accent)}`,
          )
          .join(''),
        '0 32px 40px',
      ),
      footer(NAVY.accent),
    ]),
  },
  {
    key: 'fw-food',
    name: 'Hospitality / restaurant',
    category: 'Promotion',
    layout: 'full',
    description: 'Warm neutral palette, hero photo, menu highlights and booking.',
    subject: 'Our new seasonal menu, {{firstName}}',
    previewText: 'Four new dishes from our kitchen. Reserve your table.',
    accent: ESPRESSO.accent,
    html: doc([
      masthead(ESPRESSO, 'Reservations'),
      band('#ffffff', image('https://placehold.co/1280x680/e7e0d8/57534e?text=Seasonal+menu', 'Seasonal menu'), '0'),
      band(
        '#faf7f2',
        `<div style="text-align:center;">
${eyebrow('Seasonal menu', ESPRESSO.accent)}
${h1('Fresh from our kitchen', '#292524', 'center')}
${p('Hi {{firstName}}, our chef has introduced four new dishes made with local, seasonal produce. We would be delighted to welcome you.', '#44403c', 'center', 17)}
${btn('Reserve a table', 'https://example.com/book', ESPRESSO.dark, '#ffffff', 'center')}
</div>`,
        '48px 32px',
      ),
      band(
        '#ffffff',
        cols([
          feature(ESPRESSO.accent, 'Wood-fired flatbread', 'Burrata, basil and heirloom tomato.'),
          feature(ESPRESSO.accent, 'Handmade pappardelle', 'Wild mushroom and aged parmesan.'),
          feature(ESPRESSO.accent, 'Olive oil cake', 'Citrus, crème fraîche and honey.'),
        ]),
      ),
      band('#faf7f2', p('12 Harbour Road &nbsp;·&nbsp; Open daily 12:00 to 23:00 &nbsp;·&nbsp; (000) 000-0000', '#57534e', 'center', 14), '22px 32px'),
      footer(ESPRESSO.accent),
    ]),
  },
  {
    key: 'fw-saas-update',
    name: 'Product update',
    category: 'Announcement',
    layout: 'full',
    description: 'Monthly changelog with screenshot and New / Improved / Fixed sections.',
    subject: 'Product update: what we shipped this month',
    previewText: 'Smart scheduling, faster dashboards and 12 fixes.',
    accent: PLUM.accent,
    html: doc([
      masthead(PLUM, 'Product update'),
      band(
        PLUM.dark,
        `${eyebrow('Monthly update', '#a5b4fc')}
${h1('What we shipped this month', '#ffffff')}
${p('Hi {{firstName}}, here is a summary of this month’s improvements. Most of them came directly from customer feedback.', '#c7d2fe', 'left', 17)}`,
        '40px 32px 48px',
      ),
      band(SOFT, image('https://placehold.co/1280x640/e2e8f0/475569?text=Product+screenshot', 'Product screenshot'), '32px 32px 0'),
      band(
        '#ffffff',
        [
          ['New', '#15803d', 'Smart scheduling', 'Emails are delivered at the hour each contact is most likely to open them.'],
          ['Improved', PLUM.accent, 'Dashboards load three times faster', 'Large accounts now load reports in under a second.'],
          ['Fixed', MUTED, '12 issues resolved', 'Including the timezone offset on scheduled campaigns.'],
        ]
          .map(
            ([tag, color, title, text], i) => `${i ? rule : ''}
<span style="display:inline-block;border:1px solid ${color};color:${color};font-family:${FONT};font-size:11px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;padding:3px 8px;border-radius:4px;">${tag}</span>
<div style="font-family:${FONT};font-size:18px;font-weight:bold;color:${INK};margin:12px 0 6px;">${title}</div>
${p(text!, MUTED, 'left', 15)}`,
          )
          .join('') + btn('See all release notes', 'https://example.com/changelog', PLUM.accent),
      ),
      footer(PLUM.accent),
    ]),
  },
  {
    key: 'fw-birthday',
    name: 'Customer appreciation',
    category: 'Seasonal',
    layout: 'full',
    description: 'Understated thank-you or anniversary note with a gift code.',
    subject: 'Thank you for being with us, {{firstName}}',
    previewText: 'A small gift to say thank you.',
    accent: INK_GOLD.accent,
    html: doc([
      masthead(INK_GOLD, '', false),
      band(
        '#ffffff',
        `<div style="text-align:center;">
${eyebrow('With thanks', INK_GOLD.accent)}
${h1('Thank you, {{firstName}}', INK, 'center')}
${p('Customers like you are the reason we do what we do. As a small token of our appreciation, please enjoy this gift on your next order.', BODY, 'center', 17)}
</div>`,
        '56px 32px 32px',
      ),
      band(
        '#ffffff',
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="background:${SOFT};border:1px solid ${LINE};border-radius:8px;padding:32px;text-align:center;font-family:${FONT};">
<div style="font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:${MUTED};">Your gift</div>
<div style="font-size:40px;line-height:48px;font-weight:bold;color:${INK};margin:8px 0;">$20 credit</div>
<div style="display:inline-block;border:1px dashed #a8a29e;padding:10px 24px;font-size:20px;font-weight:bold;letter-spacing:3px;color:${INK_GOLD.accent};">THANKYOU20</div>
<div style="font-size:13px;color:${MUTED};margin-top:12px;">Valid for 30 days on any order.</div>
</td></tr></table>
${btn('Use my gift', 'https://example.com/gift', INK_GOLD.dark, '#ffffff', 'center')}`,
        '0 32px 56px',
      ),
      footer(INK_GOLD.accent),
    ]),
  },
  {
    key: 'fw-fitness',
    name: 'Program enrollment',
    category: 'Engagement',
    layout: 'full',
    description: 'Course or program sign-up with key stats and a 4-week outline.',
    subject: '{{firstName}}, enrollment is open for the 30-day program',
    previewText: 'Twenty minutes a day, a clear plan, and a community to support you.',
    accent: FOREST.accent,
    html: doc([
      masthead(FOREST, 'Enrollment open'),
      band(
        FOREST.dark,
        `${eyebrow('Starts Monday', '#86efac')}
${h1('The 30-day program', '#ffffff')}
${p('Hi {{firstName}}, a structured plan of twenty minutes a day, with guidance from our coaches and a community to keep you on track.', '#d1e7dc', 'left', 17)}
${btn('Enroll now', 'https://example.com/program', '#ffffff', FOREST.dark)}`,
        '40px 32px 56px',
      ),
      band(
        SOFT,
        cols([stat('5,000+', 'Members enrolled'), stat('20 min', 'Per day'), stat('4.9/5', 'Average rating')]),
        '32px 32px',
        true,
      ),
      band(
        '#ffffff',
        `${h2('Program outline')}
${step(1, FOREST.accent, 'Week 1: Foundations', 'Build the routine and learn the core techniques.')}
${step(2, FOREST.accent, 'Week 2: Strength', 'Introduce progressive resistance sessions.')}
${step(3, FOREST.accent, 'Week 3: Endurance', 'Increase pace and session intensity.')}
${step(4, FOREST.accent, 'Week 4: Performance', 'Consolidate progress and set your next goals.')}`,
      ),
      footer(FOREST.accent),
    ]),
  },
  {
    key: 'fw-real-estate',
    name: 'Property listing',
    category: 'Announcement',
    layout: 'full',
    description: 'Listing with large photo, price, key facts and a viewing button.',
    subject: 'New listing: The Garden House, Greenfield',
    previewText: '3 bedrooms, 2 bathrooms, south-facing garden. Viewings this weekend.',
    accent: FOREST.accent,
    html: doc([
      masthead(FOREST, 'New listing'),
      band('#ffffff', image('https://placehold.co/1280x720/e2e8f0/475569?text=The+Garden+House', 'The Garden House'), '0'),
      band(
        '#ffffff',
        `${eyebrow('Oak Avenue, Greenfield', FOREST.accent)}
${h1('The Garden House', INK)}
<div style="font-family:${FONT};font-size:24px;font-weight:bold;color:${INK};margin:0 0 16px;">$585,000</div>
${p('Hi {{firstName}}, this bright family home offers an open-plan kitchen, a south-facing garden and a quiet residential street, a short walk from the park and local schools.', BODY)}`,
        '40px 32px 24px',
      ),
      band(
        SOFT,
        cols([stat('3', 'Bedrooms'), stat('2', 'Bathrooms'), stat('1,650', 'Square feet')]),
        '28px 32px',
        true,
      ),
      band(
        '#ffffff',
        `${btn('Book a viewing', 'https://example.com/viewing', FOREST.dark)}
<div style="height:12px;"></div>
${p('Viewings are available this Saturday and Sunday between 10:00 and 16:00.', MUTED, 'left', 14)}`,
        '32px 32px 48px',
      ),
      footer(FOREST.accent),
    ]),
  },
];
