'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import {
  AppWindow,
  ArrowLeft,
  Building2,
  CalendarDays,
  CheckCircle,
  DollarSign,
  FileText,
  Globe,
  GripHorizontal,
  Mail,
  Notebook,
  Phone,
  Rocket,
  RotateCcw,
  Send,
  Sparkles,
  Tag,
  User,
} from 'lucide-react';

/* ─── Types ─── */

type HandoffType = 'existing-app' | 'new-project' | null;

interface ExistingAppData {
  companyName: string;
  contactPerson: string;
  email: string;
  phone: string;
  appName: string;
  appUrl: string;
  description: string;
  priority: string;
  notes: string;
}

interface NewProjectData {
  companyName: string;
  contactPerson: string;
  email: string;
  phone: string;
  projectName: string;
  projectDescription: string;
  approvedBudget: string;
  expectedStartDate: string;
  notes: string;
}

/* ─── Initial state ─── */

const initialExistingApp: ExistingAppData = {
  companyName: '',
  contactPerson: '',
  email: '',
  phone: '',
  appName: '',
  appUrl: '',
  description: '',
  priority: 'medium',
  notes: '',
};

const initialNewProject: NewProjectData = {
  companyName: '',
  contactPerson: '',
  email: '',
  phone: '',
  projectName: '',
  projectDescription: '',
  approvedBudget: '',
  expectedStartDate: '',
  notes: '',
};

/* ─── Shared field wrapper ─── */

function FieldRow({
  icon: Icon,
  label,
  required,
  children,
}: {
  icon: React.ElementType;
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5 group/field">
      <Label className="flex items-center gap-1.5 text-sm font-medium text-zinc-300 group-focus-within/field:text-green-400 transition-colors duration-200">
        <Icon className="size-3.5 text-zinc-500 group-focus-within/field:text-green-400/70 transition-colors duration-200" />
        {label}
        {required && <span className="text-green-400/70">*</span>}
      </Label>
      {children}
    </div>
  );
}

/* ─── Existing App Form ─── */

function ExistingAppForm() {
  const [formData, setFormData] = useState<ExistingAppData>(initialExistingApp);
  const [submitted, setSubmitted] = useState(false);

  const handleChange = (field: keyof ExistingAppData, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    console.log('Existing App Handoff Submitted:', formData);
    setSubmitted(true);
  };

  const handleReset = () => {
    setFormData(initialExistingApp);
    setSubmitted(false);
  };

  if (submitted) {
    return (
      <div className="animate-in fade-in slide-in-from-bottom-4 duration-700">
        <Card className="relative overflow-hidden border-green-500/20 bg-gradient-to-br from-zinc-900 via-zinc-900/95 to-zinc-950 p-8 text-center shadow-2xl shadow-green-500/5">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-green-500/8 via-transparent to-transparent" />
          <CardHeader className="relative">
            <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-full bg-green-500/10 ring-1 ring-green-400/20">
              <CheckCircle className="size-8 text-green-400" />
            </div>
            <CardTitle className="text-2xl font-semibold text-green-400">
              Handoff Submitted
            </CardTitle>
            <CardDescription className="mt-2 text-base text-zinc-400">
              The handoff for{' '}
              <span className="font-medium text-zinc-200">
                {formData.companyName}
              </span>{' '}
              &mdash;{' '}
              <span className="font-medium text-zinc-200">
                {formData.appName}
              </span>{' '}
              has been recorded.
            </CardDescription>
          </CardHeader>
          <CardContent className="relative pt-2">
            <Button
              onClick={handleReset}
              className="bg-green-500/10 text-green-400 ring-1 ring-green-400/20 hover:bg-green-500/20 hover:ring-green-400/30 transition-all duration-300"
            >
              <RotateCcw className="mr-2 size-4" />
              Submit Another
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="animate-in fade-in slide-in-from-bottom-4 duration-700">
      <Card className="relative overflow-hidden border-zinc-800 bg-gradient-to-br from-zinc-900/95 via-zinc-900/80 to-zinc-950/95 shadow-2xl shadow-black/40 backdrop-blur-xl">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-green-500/5 via-transparent to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-green-400/20 to-transparent" />

        <CardHeader className="relative">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-green-500/10 ring-1 ring-green-400/15">
              <AppWindow className="size-5 text-green-400" />
            </div>
            <div>
              <CardTitle className="text-lg font-semibold text-zinc-100">
                Existing App Handoff
              </CardTitle>
              <CardDescription className="text-sm text-zinc-500">
                Hand off work for an app that is already live or in development
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="relative space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <FieldRow icon={Building2} label="Company Name" required>
              <Input
                id="ea-companyName"
                value={formData.companyName}
                onChange={(e) => handleChange('companyName', e.target.value)}
                placeholder="Acme Corp"
                required
                className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
              />
            </FieldRow>

            <FieldRow icon={User} label="Contact Person" required>
              <Input
                id="ea-contactPerson"
                value={formData.contactPerson}
                onChange={(e) => handleChange('contactPerson', e.target.value)}
                placeholder="John Doe"
                required
                className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
              />
            </FieldRow>

            <FieldRow icon={Mail} label="Email">
              <Input
                id="ea-email"
                type="email"
                value={formData.email}
                onChange={(e) => handleChange('email', e.target.value)}
                placeholder="john@acme.com"
                className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
              />
            </FieldRow>

            <FieldRow icon={Phone} label="Phone">
              <Input
                id="ea-phone"
                type="tel"
                value={formData.phone}
                onChange={(e) => handleChange('phone', e.target.value)}
                placeholder="+1 555-123-4567"
                className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
              />
            </FieldRow>
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <FieldRow icon={Tag} label="Existing App Name" required>
              <Input
                id="ea-appName"
                value={formData.appName}
                onChange={(e) => handleChange('appName', e.target.value)}
                placeholder="e.g. Customer Portal"
                required
                className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
              />
            </FieldRow>

            <FieldRow icon={Globe} label="App URL / Identifier">
              <Input
                id="ea-appUrl"
                value={formData.appUrl}
                onChange={(e) => handleChange('appUrl', e.target.value)}
                placeholder="https://app.acme.com"
                className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
              />
            </FieldRow>
          </div>

          <FieldRow icon={FileText} label="Description of Changes Needed" required>
            <Textarea
              id="ea-description"
              value={formData.description}
              onChange={(e) => handleChange('description', e.target.value)}
              placeholder="Describe the changes, features, or fixes required..."
              className="min-h-32 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200 resize-none"
              required
            />
          </FieldRow>

          <FieldRow icon={GripHorizontal} label="Priority">
            <Select
              value={formData.priority}
              onValueChange={(v) => handleChange('priority', v ?? 'medium')}
            >
              <SelectTrigger className="h-10 w-full border-zinc-800 bg-zinc-900/50 text-zinc-100 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200">
                <SelectValue placeholder="Select priority" />
              </SelectTrigger>
              <SelectContent className="border-zinc-800 bg-zinc-900 text-zinc-100">
                <SelectItem value="low">Low</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="high">High</SelectItem>
                <SelectItem value="urgent">Urgent</SelectItem>
              </SelectContent>
            </Select>
          </FieldRow>

          <FieldRow icon={Notebook} label="Additional Notes">
            <Textarea
              id="ea-notes"
              value={formData.notes}
              onChange={(e) => handleChange('notes', e.target.value)}
              placeholder="Any additional context or special instructions..."
              className="min-h-24 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200 resize-none"
            />
          </FieldRow>

          <div className="flex gap-3 pt-2">
            <Button
              type="submit"
              className="flex-1 bg-gradient-to-r from-green-500 to-emerald-600 text-white shadow-lg shadow-green-500/20 hover:from-green-400 hover:to-emerald-500 hover:shadow-green-500/30 transition-all duration-300"
            >
              <Send className="mr-2 size-4" />
              Submit Handoff
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleReset}
              className="border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-300 transition-all duration-200"
            >
              <RotateCcw className="mr-2 size-4" />
              Clear
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}

/* ─── New Project Form ─── */

function NewProjectForm() {
  const [formData, setFormData] = useState<NewProjectData>(initialNewProject);
  const [submitted, setSubmitted] = useState(false);

  const handleChange = (field: keyof NewProjectData, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    console.log('New Project Handoff Submitted:', formData);
    setSubmitted(true);
  };

  const handleReset = () => {
    setFormData(initialNewProject);
    setSubmitted(false);
  };

  if (submitted) {
    return (
      <div className="animate-in fade-in slide-in-from-bottom-4 duration-700">
        <Card className="relative overflow-hidden border-green-500/20 bg-gradient-to-br from-zinc-900 via-zinc-900/95 to-zinc-950 p-8 text-center shadow-2xl shadow-green-500/5">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-green-500/8 via-transparent to-transparent" />
          <CardHeader className="relative">
            <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-full bg-green-500/10 ring-1 ring-green-400/20">
              <CheckCircle className="size-8 text-green-400" />
            </div>
            <CardTitle className="text-2xl font-semibold text-green-400">
              New Project Handoff Submitted
            </CardTitle>
            <CardDescription className="mt-2 text-base text-zinc-400">
              The handoff for{' '}
              <span className="font-medium text-zinc-200">
                {formData.companyName}
              </span>{' '}
              &mdash;{' '}
              <span className="font-medium text-zinc-200">
                {formData.projectName}
              </span>{' '}
              has been recorded.
            </CardDescription>
          </CardHeader>
          <CardContent className="relative pt-2">
            <Button
              onClick={handleReset}
              className="bg-green-500/10 text-green-400 ring-1 ring-green-400/20 hover:bg-green-500/20 hover:ring-green-400/30 transition-all duration-300"
            >
              <RotateCcw className="mr-2 size-4" />
              Submit Another
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="animate-in fade-in slide-in-from-bottom-4 duration-700">
      <Card className="relative overflow-hidden border-zinc-800 bg-gradient-to-br from-zinc-900/95 via-zinc-900/80 to-zinc-950/95 shadow-2xl shadow-black/40 backdrop-blur-xl">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-green-500/5 via-transparent to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-green-400/20 to-transparent" />

        <CardHeader className="relative">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-green-500/10 ring-1 ring-green-400/15">
              <Rocket className="size-5 text-green-400" />
            </div>
            <div>
              <CardTitle className="text-lg font-semibold text-zinc-100">
                New Project Handoff
              </CardTitle>
              <CardDescription className="text-sm text-zinc-500">
                Hand off a newly closed project to the engineering team
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="relative space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <FieldRow icon={Building2} label="Company Name" required>
              <Input
                id="np-companyName"
                value={formData.companyName}
                onChange={(e) => handleChange('companyName', e.target.value)}
                placeholder="Acme Corp"
                required
                className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
              />
            </FieldRow>

            <FieldRow icon={User} label="Contact Person" required>
              <Input
                id="np-contactPerson"
                value={formData.contactPerson}
                onChange={(e) => handleChange('contactPerson', e.target.value)}
                placeholder="John Doe"
                required
                className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
              />
            </FieldRow>

            <FieldRow icon={Mail} label="Email">
              <Input
                id="np-email"
                type="email"
                value={formData.email}
                onChange={(e) => handleChange('email', e.target.value)}
                placeholder="john@acme.com"
                className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
              />
            </FieldRow>

            <FieldRow icon={Phone} label="Phone">
              <Input
                id="np-phone"
                type="tel"
                value={formData.phone}
                onChange={(e) => handleChange('phone', e.target.value)}
                placeholder="+1 555-123-4567"
                className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
              />
            </FieldRow>
          </div>

          <FieldRow icon={Tag} label="Project Name" required>
            <Input
              id="np-projectName"
              value={formData.projectName}
              onChange={(e) => handleChange('projectName', e.target.value)}
              placeholder="e.g. E-Commerce Platform"
              required
              className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
            />
          </FieldRow>

          <FieldRow icon={FileText} label="Project Description" required>
            <Textarea
              id="np-projectDescription"
              value={formData.projectDescription}
              onChange={(e) => handleChange('projectDescription', e.target.value)}
              placeholder="Describe the project scope, objectives, and key deliverables..."
              className="min-h-32 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200 resize-none"
              required
            />
          </FieldRow>

          <div className="grid gap-5 sm:grid-cols-2">
            <FieldRow icon={DollarSign} label="Approved Budget">
              <Input
                id="np-approvedBudget"
                value={formData.approvedBudget}
                onChange={(e) => handleChange('approvedBudget', e.target.value)}
                placeholder="$50,000"
                className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
              />
            </FieldRow>

            <FieldRow icon={CalendarDays} label="Expected Start Date">
              <Input
                id="np-expectedStartDate"
                type="date"
                value={formData.expectedStartDate}
                onChange={(e) => handleChange('expectedStartDate', e.target.value)}
                className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 [color-scheme:dark] focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
              />
            </FieldRow>
          </div>

          <FieldRow icon={Notebook} label="Additional Notes">
            <Textarea
              id="np-notes"
              value={formData.notes}
              onChange={(e) => handleChange('notes', e.target.value)}
              placeholder="Any additional context or special instructions..."
              className="min-h-24 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200 resize-none"
            />
          </FieldRow>

          <div className="flex gap-3 pt-2">
            <Button
              type="submit"
              className="flex-1 bg-gradient-to-r from-green-500 to-emerald-600 text-white shadow-lg shadow-green-500/20 hover:from-green-400 hover:to-emerald-500 hover:shadow-green-500/30 transition-all duration-300"
            >
              <Send className="mr-2 size-4" />
              Submit Handoff
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleReset}
              className="border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-300 transition-all duration-200"
            >
              <RotateCcw className="mr-2 size-4" />
              Clear
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}

/* ─── Selection cards ─── */

function SelectionCard({
  icon: Icon,
  title,
  description,
  features,
  isHovered,
  onHover,
  onClick,
}: {
  icon: React.ElementType;
  title: string;
  description: string;
  features: string[];
  isHovered: boolean;
  onHover: (v: boolean) => void;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      className={cn(
        'group relative w-full overflow-hidden rounded-2xl border p-6 text-left text-base shadow-2xl backdrop-blur-xl transition-all duration-500 outline-none',
        'border-zinc-800 bg-zinc-900/40',
        isHovered && 'border-green-500/40 bg-zinc-900/60 shadow-green-500/10',
        'focus-visible:ring-2 focus-visible:ring-green-400/50 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950',
      )}
    >
      {/* Hover glow */}
      <div
        className={cn(
          'pointer-events-none absolute -inset-1 opacity-0 blur-2xl transition-opacity duration-500',
          isHovered && 'opacity-100',
        )}
        style={{
          background:
            'radial-gradient(600px circle at var(--mouse-x, 50%) var(--mouse-y, 50%), rgba(34, 197, 94, 0.06), transparent 40%)',
        }}
      />

      {/* Top accent line */}
      <div
        className={cn(
          'pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-green-400/0 to-transparent transition-all duration-500',
          isHovered && 'via-green-400/30',
        )}
      />

      {/* Icon */}
      <div
        className={cn(
          'relative mb-5 flex size-12 items-center justify-center rounded-xl bg-zinc-800/50 ring-1 ring-zinc-700/50 transition-all duration-500',
          isHovered && 'bg-green-500/10 ring-green-400/20 scale-110',
        )}
      >
        <Icon
          className={cn(
            'size-6 text-zinc-400 transition-all duration-500',
            isHovered && 'text-green-400',
          )}
        />
      </div>

      {/* Content */}
      <div className="relative space-y-3">
        <h3
          className={cn(
            'text-xl font-semibold text-zinc-100 transition-colors duration-300',
            isHovered && 'text-green-400',
          )}
        >
          {title}
        </h3>
        <p className="text-sm leading-relaxed text-zinc-500">{description}</p>

        <ul className="space-y-1.5 pt-1">
          {features.map((f) => (
            <li
              key={f}
              className="flex items-center gap-2 text-sm text-zinc-600"
            >
              <span
                className={cn(
                  'size-1 rounded-full bg-zinc-700 transition-colors duration-300',
                  isHovered && 'bg-green-400/50',
                )}
              />
              {f}
            </li>
          ))}
        </ul>
      </div>

      {/* Arrow */}
      <div className="relative mt-6 flex items-center gap-1 text-sm font-medium text-zinc-600 transition-all duration-300 group-hover:text-green-400">
        Select
        <ArrowLeft className="size-3.5 rotate-180 transition-transform duration-300 group-hover:translate-x-0.5" />
      </div>

      {/* Corner decoration */}
      <div
        className={cn(
          'pointer-events-none absolute -bottom-8 -right-8 size-24 rounded-full bg-green-500/0 blur-3xl transition-all duration-700',
          isHovered && 'bg-green-500/8',
        )}
      />
    </button>
  );
}

/* ─── Main page ─── */

export default function SalesHandoffSpecialist() {
  const [selectedType, setSelectedType] = useState<HandoffType>(null);
  const [hoveredCard, setHoveredCard] = useState<HandoffType>(null);

  return (
    <div className="relative min-h-screen overflow-hidden bg-zinc-950">
      {/* ── Ambient background glow ── */}
      <div className="pointer-events-none fixed inset-0">
        {/* Top-right orb */}
        <div className="absolute -top-48 -right-48 size-[36rem] animate-pulse rounded-full bg-emerald-500/5 blur-[120px] [animation-duration:8s]" />
        {/* Bottom-left orb */}
        <div className="absolute -bottom-48 -left-48 size-[36rem] animate-pulse rounded-full bg-green-500/4 blur-[120px] [animation-duration:10s] [animation-delay:2s]" />
        {/* Center subtle glow */}
        <div className="absolute top-1/3 left-1/2 size-96 -translate-x-1/2 animate-pulse rounded-full bg-green-400/3 blur-[100px] [animation-duration:12s] [animation-delay:4s]" />
        {/* Grid pattern */}
        <div
          className="absolute inset-0 opacity-[0.015]"
          style={{
            backgroundImage:
              'radial-gradient(circle at 1px 1px, rgb(255 255 255 / 0.15) 1px, transparent 0)',
            backgroundSize: '40px 40px',
          }}
        />
      </div>

      {/* ── Header ── */}
      <header className="relative pt-12 pb-8 text-center">
        <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-green-500/15 to-emerald-500/10 ring-1 ring-green-400/15 shadow-lg shadow-green-500/5">
          <Sparkles className="size-7 text-green-400" />
        </div>
        <h1 className="bg-gradient-to-r from-green-300 via-green-400 to-emerald-400 bg-clip-text text-4xl font-bold text-transparent sm:text-5xl">
          Sales Handoff Specialist
        </h1>
        <p className="mx-auto mt-3 max-w-lg text-base text-zinc-500">
          Record and route sales handoffs to the engineering team with all the
          context they need.
        </p>
        <div className="mx-auto mt-4 h-px max-w-sm bg-gradient-to-r from-transparent via-green-400/15 to-transparent" />
      </header>

      {/* ── Body ── */}
      <main className="relative mx-auto max-w-4xl px-4 pb-20">
        {!selectedType && (
          <div className="animate-in fade-in slide-in-from-bottom-6 duration-700">
            <p className="mb-6 text-center text-sm font-medium uppercase tracking-widest text-zinc-600">
              Choose handoff type
            </p>
            <div className="grid gap-5 md:grid-cols-2">
              <SelectionCard
                icon={AppWindow}
                title="Existing App"
                description="Hand off work for an app that is already live or in development — changes, features, or fixes."
                features={[
                  'Changes & enhancements',
                  'Bug fixes & maintenance',
                  'Feature requests',
                ]}
                isHovered={hoveredCard === 'existing-app'}
                onHover={(v) => setHoveredCard(v ? 'existing-app' : null)}
                onClick={() => setSelectedType('existing-app')}
              />
              <SelectionCard
                icon={Rocket}
                title="New Project"
                description="Hand off a new project we&apos;ve closed — scope, budget, and timeline for engineering."
                features={[
                  'Greenfield development',
                  'Fixed-budget projects',
                  'Timeline & milestones',
                ]}
                isHovered={hoveredCard === 'new-project'}
                onHover={(v) => setHoveredCard(v ? 'new-project' : null)}
                onClick={() => setSelectedType('new-project')}
              />
            </div>
          </div>
        )}

        {selectedType && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
            <button
              onClick={() => setSelectedType(null)}
              className="group mb-5 flex items-center gap-1.5 text-sm font-medium text-zinc-500 transition-all duration-200 hover:text-zinc-300"
            >
              <ArrowLeft className="size-4 transition-transform duration-200 group-hover:-translate-x-0.5" />
              Back to selection
            </button>
            {selectedType === 'existing-app' && <ExistingAppForm />}
            {selectedType === 'new-project' && <NewProjectForm />}
          </div>
        )}
      </main>
    </div>
  );
}
