import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { LineChart } from 'lucide-react';
import { toast } from 'sonner';
import type { ReactNode } from 'react';
import { Field, PageLoader, Spinner } from '@/components/ui';
import { getErrorMessage, roleLabels } from '@/lib/utils';
import { useAcceptInviteMutation, useGetInviteQuery, useLoginMutation, useRegisterMutation } from './authApi';

function AuthShell({ title, subtitle, children }: { title: string; subtitle: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-brand-50 via-white to-slate-100 px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-4 rounded-xl bg-gradient-to-br from-red-600 to-orange-500 p-2.5 text-white shadow-lg shadow-orange-600/25">
            <LineChart className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm text-slate-500">{subtitle}</p>
        </div>
        <div className="card p-6">{children}</div>
      </div>
    </div>
  );
}

const loginSchema = z.object({
  email: z.string().email('Enter a valid email'),
  password: z.string().min(1, 'Password is required'),
});

export function LoginPage() {
  const [login, { isLoading }] = useLoginMutation();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/';
  const { register, handleSubmit, formState } = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await login(values).unwrap();
      navigate(from, { replace: true });
    } catch (err) {
      toast.error(getErrorMessage(err, 'Sign in failed'));
    }
  });

  return (
    <AuthShell
      title="Welcome back"
      subtitle={
        <>
          No account?{' '}
          <Link to="/register" className="font-medium text-brand-700 hover:underline">
            Create one
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field label="Email" htmlFor="email" error={formState.errors.email?.message}>
          <input id="email" type="email" autoComplete="email" className="input" {...register('email')} />
        </Field>
        <Field label="Password" htmlFor="password" error={formState.errors.password?.message}>
          <input id="password" type="password" autoComplete="current-password" className="input" {...register('password')} />
        </Field>
        <button type="submit" className="btn-primary w-full" disabled={isLoading}>
          {isLoading && <Spinner />} Sign in
        </button>
      </form>
    </AuthShell>
  );
}

const registerSchema = z.object({
  name: z.string().trim().min(1, 'Your name is required').max(100),
  email: z.string().email('Enter a valid email'),
  password: z.string().min(8, 'Use at least 8 characters').max(128),
  workspaceName: z.string().trim().min(1, 'Your company name is required').max(120),
});

export function RegisterPage() {
  const [registerUser, { isLoading }] = useRegisterMutation();
  const navigate = useNavigate();
  const { register, handleSubmit, formState } = useForm<z.infer<typeof registerSchema>>({
    resolver: zodResolver(registerSchema),
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await registerUser(values).unwrap();
      toast.success('Workspace created');
      navigate('/', { replace: true });
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not create account'));
    }
  });

  return (
    <AuthShell
      title="Set up your sales CRM"
      subtitle={
        <>
          Already registered?{' '}
          <Link to="/login" className="font-medium text-brand-700 hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field
          label="Company name"
          htmlFor="workspaceName"
          error={formState.errors.workspaceName?.message}
          hint="Joining your team instead? Ask your admin for an invite link."
        >
          <input id="workspaceName" autoComplete="organization" className="input" {...register('workspaceName')} />
        </Field>
        <Field label="Your name" htmlFor="name" error={formState.errors.name?.message}>
          <input id="name" autoComplete="name" className="input" {...register('name')} />
        </Field>
        <Field label="Email" htmlFor="email" error={formState.errors.email?.message}>
          <input id="email" type="email" autoComplete="email" className="input" {...register('email')} />
        </Field>
        <Field label="Password" htmlFor="password" error={formState.errors.password?.message}>
          <input id="password" type="password" autoComplete="new-password" className="input" {...register('password')} />
        </Field>
        <button type="submit" className="btn-primary w-full" disabled={isLoading}>
          {isLoading && <Spinner />} Create workspace
        </button>
      </form>
    </AuthShell>
  );
}

const acceptSchema = z.object({
  name: z.string().trim().min(1, 'Your name is required').max(100),
  password: z.string().min(8, 'Use at least 8 characters').max(128),
});

export function AcceptInvitePage() {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const { data: invite, isLoading, error } = useGetInviteQuery(token);
  const [accept, { isLoading: accepting }] = useAcceptInviteMutation();
  const { register, handleSubmit, formState } = useForm<z.infer<typeof acceptSchema>>({
    resolver: zodResolver(acceptSchema),
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await accept({ token, ...values }).unwrap();
      toast.success('Welcome to the team');
      navigate('/', { replace: true });
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not accept the invite'));
    }
  });

  if (isLoading) return <PageLoader />;

  if (error || !invite) {
    return (
      <AuthShell title="Invite not valid" subtitle={getErrorMessage(error, 'This invite link is invalid or expired.')}>
        <Link to="/login" className="btn-secondary w-full">
          Go to sign in
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={`Join ${invite.workspaceName}`}
      subtitle={<>You were invited as {roleLabels[invite.role].toLowerCase()}.</>}
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field label="Email" htmlFor="email">
          <input id="email" className="input" value={invite.email} disabled readOnly />
        </Field>
        <Field label="Your name" htmlFor="name" error={formState.errors.name?.message}>
          <input id="name" autoComplete="name" className="input" autoFocus {...register('name')} />
        </Field>
        <Field label="Choose a password" htmlFor="password" error={formState.errors.password?.message}>
          <input id="password" type="password" autoComplete="new-password" className="input" {...register('password')} />
        </Field>
        <button type="submit" className="btn-primary w-full" disabled={accepting}>
          {accepting && <Spinner />} Join workspace
        </button>
      </form>
    </AuthShell>
  );
}
