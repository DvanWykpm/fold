interface PageHeaderProps {
  index?: string;
  title: string;
  description?: string;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
}

export function PageHeader({ title, description, meta, actions }: PageHeaderProps) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-k-border pb-5">
      <div className="space-y-1.5 min-w-0">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-[26px] font-semibold tracking-[-0.03em] text-k-ink leading-tight">
            {title}
          </h1>
          {meta && <div className="fig-meta">{meta}</div>}
        </div>
        {description && (
          <p className="text-[13px] text-k-ink-2 max-w-2xl leading-relaxed">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}
