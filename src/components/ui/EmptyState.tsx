import React from 'react';

export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
    <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-olive-pale text-olive-secondary">
      {icon}
    </div>
    <h4 className="text-sm font-semibold text-olive-dark">{title}</h4>
    <p className="mt-1 max-w-sm text-xs text-olive-muted">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);
