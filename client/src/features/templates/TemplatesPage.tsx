import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Copy, Eye, FileText, LayoutTemplate, Monitor, Plus, Smartphone, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge, EmptyState, Modal, PageHeader, PageLoader, Spinner } from '@/components/ui';
import { cn, formatDate, getErrorMessage } from '@/lib/utils';
import type { AiDraft, LibraryTemplate, Template } from '@/types';
import { AiGenerateModal } from '@/features/ai/AiGenerateModal';
import {
  useCopyLibraryTemplateMutation,
  useCreateTemplateMutation,
  useDeleteTemplateMutation,
  useDuplicateTemplateMutation,
  useGetTemplateLibraryQuery,
  useGetTemplatesQuery,
} from './templatesApi';

/** Scaled-down live render of an email, used as a card thumbnail. */
function Thumb({ html, title, className }: { html: string; title: string; className?: string }) {
  return (
    <div className={cn('h-48 overflow-hidden border-b border-slate-100 bg-slate-100', className)}>
      <iframe
        title={title}
        srcDoc={html}
        sandbox=""
        tabIndex={-1}
        className="pointer-events-none h-[768px] w-[250%] origin-top-left scale-[0.4]"
      />
    </div>
  );
}

function Gallery() {
  const navigate = useNavigate();
  const { data: library = [], isLoading } = useGetTemplateLibraryQuery();
  const [copy, { isLoading: copying, originalArgs }] = useCopyLibraryTemplateMutation();
  const [previewing, setPreviewing] = useState<LibraryTemplate | null>(null);
  const [category, setCategory] = useState('All');
  const [layout, setLayout] = useState<'all' | 'full' | 'boxed'>('all');
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');

  const categories = ['All', ...new Set(library.map((t) => t.category))];
  const shown = library.filter(
    (t) => (category === 'All' || t.category === category) && (layout === 'all' || t.layout === layout),
  );

  const use = async (t: LibraryTemplate) => {
    try {
      const created = await copy(t.key).unwrap();
      toast.success(`"${t.name}" added to your templates`);
      navigate(`/templates/${created.id}`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  if (isLoading) return <PageLoader />;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="mr-2 inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
          {(
            [
              ['all', `All layouts (${library.length})`],
              ['full', `Full width (${library.filter((t) => t.layout === 'full').length})`],
              ['boxed', `Boxed (${library.filter((t) => t.layout === 'boxed').length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setLayout(key)}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs font-medium',
                layout === key ? 'bg-brand-700 text-white' : 'text-slate-600 hover:bg-slate-100',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {categories.map((c) => (
          <button
            key={c}
            onClick={() => setCategory(c)}
            className={cn(
              'rounded-full border px-3 py-1 text-xs font-medium',
              category === c ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300',
            )}
          >
            {c}
          </button>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((t) => (
          <div key={t.key} className="card flex flex-col overflow-hidden">
            <button onClick={() => setPreviewing(t)} className="block text-left" aria-label={`Preview ${t.name}`}>
              <Thumb html={t.previewHtml} title={t.name} />
            </button>
            <div className="flex flex-1 flex-col p-4">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: t.accent }} />
                <h3 className="font-medium text-slate-900">{t.name}</h3>
                <Badge className="ml-auto">{t.category}</Badge>
              </div>
              {t.layout === 'full' && (
                <Badge tone="violet" className="mt-2 self-start">
                  Full width · edge to edge
                </Badge>
              )}
              <p className="mt-1 flex-1 text-sm text-slate-500">{t.description}</p>
              <div className="mt-3 flex gap-2">
                <button className="btn-secondary btn-sm" onClick={() => setPreviewing(t)}>
                  <Eye className="h-3.5 w-3.5" /> Preview
                </button>
                <button className="btn-primary btn-sm" onClick={() => use(t)} disabled={copying}>
                  {copying && originalArgs === t.key ? <Spinner /> : <Plus className="h-3.5 w-3.5" />} Use template
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      <Modal
        open={Boolean(previewing)}
        onClose={() => setPreviewing(null)}
        size="full"
        title={previewing?.name ?? ''}
        description={previewing ? `Subject: ${previewing.previewSubject}` : undefined}
        footer={
          previewing && (
            <>
              <div className="mr-auto inline-flex rounded-lg border border-slate-200 p-0.5">
                <button
                  className={cn('btn-ghost btn-sm', device === 'desktop' && 'bg-slate-100 text-slate-900')}
                  onClick={() => setDevice('desktop')}
                >
                  <Monitor className="h-3.5 w-3.5" /> Desktop
                </button>
                <button
                  className={cn('btn-ghost btn-sm', device === 'mobile' && 'bg-slate-100 text-slate-900')}
                  onClick={() => setDevice('mobile')}
                >
                  <Smartphone className="h-3.5 w-3.5" /> Mobile
                </button>
              </div>
              <button className="btn-primary" onClick={() => use(previewing)} disabled={copying}>
                {copying && <Spinner />} Use this template
              </button>
            </>
          )
        }
      >
        {previewing && (
          <div className="-mx-5 -my-4 flex justify-center bg-slate-200">
            <iframe
              title={previewing.name}
              srcDoc={previewing.previewHtml}
              sandbox=""
              className={cn('h-[calc(100vh-11rem)] bg-white transition-all', device === 'mobile' ? 'my-4 w-[390px] rounded-xl shadow-lg' : 'w-full')}
            />
          </div>
        )}
      </Modal>
    </>
  );
}

function MyTemplates({ onBrowse, onAi }: { onBrowse: () => void; onAi: () => void }) {
  const navigate = useNavigate();
  const { data: templates = [], isLoading } = useGetTemplatesQuery();
  const [remove] = useDeleteTemplateMutation();
  const [duplicate] = useDuplicateTemplateMutation();

  const onDelete = async (t: Template) => {
    if (!confirm(`Delete "${t.name}"? Campaigns already made from it keep their own copy.`)) return;
    try {
      await remove(t.id).unwrap();
      toast.success('Template deleted');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const onDuplicate = async (t: Template) => {
    try {
      const copy = await duplicate(t.id).unwrap();
      navigate(`/templates/${copy.id}`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  if (isLoading) return <PageLoader />;
  if (templates.length === 0)
    return (
      <div className="card">
        <EmptyState
          icon={FileText}
          title="No templates yet"
          description="Start from a ready-made design, let AI write one for you, or build your own."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <button className="btn-primary" onClick={onBrowse}>
                <LayoutTemplate className="h-4 w-4" /> Browse gallery
              </button>
              <button className="btn-secondary" onClick={onAi}>
                <Sparkles className="h-4 w-4 text-violet-600" /> Write with AI
              </button>
            </div>
          }
        />
      </div>
    );

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {templates.map((t) => (
        <div key={t.id} className="card group overflow-hidden">
          <Link to={`/templates/${t.id}`} className="block">
            <Thumb html={t.html} title={t.name} />
          </Link>
          <div className="flex items-start justify-between gap-2 p-4">
            <div className="min-w-0">
              <Link to={`/templates/${t.id}`} className="block truncate font-medium text-slate-900 hover:text-brand-700">
                {t.name}
              </Link>
              <p className="truncate text-sm text-slate-500">{t.subject}</p>
              <p className="mt-1 text-xs text-slate-400">Updated {formatDate(t.updatedAt)}</p>
            </div>
            <div className="-mr-2 flex shrink-0">
              <button className="btn-ghost" aria-label="Duplicate" title="Duplicate" onClick={() => onDuplicate(t)}>
                <Copy className="h-4 w-4" />
              </button>
              <button className="btn-ghost hover:text-red-600" aria-label="Delete" title="Delete" onClick={() => onDelete(t)}>
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export default function TemplatesPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'gallery' ? 'gallery' : 'mine';
  const [aiOpen, setAiOpen] = useState(false);
  const [create] = useCreateTemplateMutation();

  const setTab = (t: 'mine' | 'gallery') => setParams(t === 'gallery' ? { tab: 'gallery' } : {}, { replace: true });

  const saveAiDraft = async (d: AiDraft) => {
    try {
      const t = await create({ name: d.name, subject: d.subject, html: d.html }).unwrap();
      toast.success('AI template saved');
      navigate(`/templates/${t.id}`);
    } catch (err) {
      toast.error(getErrorMessage(err));
      throw err;
    }
  };

  return (
    <>
      <PageHeader
        title="Templates"
        description="Reusable email designs to start campaigns from"
        actions={
          <>
            <button className="btn-secondary" onClick={() => setAiOpen(true)}>
              <Sparkles className="h-4 w-4 text-violet-600" /> Write with AI
            </button>
            <Link to="/templates/new" className="btn-primary">
              <Plus className="h-4 w-4" /> New template
            </Link>
          </>
        }
      />

      <div className="mb-5 flex gap-1 border-b border-slate-200">
        {(
          [
            ['mine', 'My templates', FileText],
            ['gallery', 'Template gallery', LayoutTemplate],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={cn(
              '-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium',
              tab === key ? 'border-brand-600 text-brand-800' : 'border-transparent text-slate-500 hover:text-slate-800',
            )}
          >
            <Icon className="h-4 w-4" /> {label}
          </button>
        ))}
      </div>

      {tab === 'gallery' ? <Gallery /> : <MyTemplates onBrowse={() => setTab('gallery')} onAi={() => setAiOpen(true)} />}

      <AiGenerateModal open={aiOpen} onClose={() => setAiOpen(false)} onUse={saveAiDraft} useLabel="Save as template" />
    </>
  );
}
