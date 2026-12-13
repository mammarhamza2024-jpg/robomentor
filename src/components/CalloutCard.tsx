import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { AlertOctagon, AlertTriangle, Info } from 'lucide-react';
import { CalloutVariant } from '../lib/markdownParser';

interface CalloutCardProps {
  variant: CalloutVariant;
  title: string;
  body: string;
}

const CALLOUT_STYLES: Record<
  CalloutVariant,
  { container: string; header: string; icon: React.ReactNode }
> = {
  DANGER: {
    container: 'bg-red-50/90 border-red-300 text-red-950',
    header: 'text-red-900 border-red-200 bg-red-100/70',
    icon: <AlertOctagon className="w-4 h-4 text-red-700 shrink-0" />,
  },
  WARNING: {
    container: 'bg-amber-50/80 border-amber-300 text-amber-950',
    header: 'text-amber-900 border-amber-200 bg-amber-100/60',
    icon: <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />,
  },
  NOTE: {
    container: 'bg-sky-50/75 border-sky-200 text-slate-900',
    header: 'text-sky-900 border-sky-200 bg-sky-100/60',
    icon: <Info className="w-4 h-4 text-sky-700 shrink-0" />,
  },
};

export const CalloutCard: React.FC<CalloutCardProps> = ({ variant, title, body }) => {
  const styles = CALLOUT_STYLES[variant];
  return (
    <div
      className={`my-2 rounded-lg border overflow-hidden ${styles.container}`}
      data-callout-variant={variant}
    >
      <div
        className={`flex items-center gap-1.5 px-2.5 py-1 border-b text-xs font-semibold ${styles.header}`}
      >
        {styles.icon}
        <span>{title}</span>
      </div>
      <div className="px-3 py-2 text-[13px] leading-snug prose-engineering">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{body}</ReactMarkdown>
      </div>
    </div>
  );
};
