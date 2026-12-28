import type { ComponentProps } from 'react';
import { run } from '../actions.ts';
import type { Action } from '../actions.ts';
import { useApp } from '../store.ts';

// A button that does one of the named actions.
export const Act = ({ on, value, ...props }: { on: Action; value?: string } & Omit<ComponentProps<'button'>, 'value' | 'onClick'>) => (
  <button type='button' data-action={on} data-value={value} onClick={() => void run(on, value)} {...props} />
);

// A page on the web. The Mac app hands it to the reader's browser.
export function Outside({ to, className, children }: { to: string } & Pick<ComponentProps<'a'>, 'className' | 'children'>) {
  const mac = useApp((s) => s.mac);
  return mac ? (
    <Act className={className} on='open-source-url' value={to}>
      {children}
    </Act>
  ) : (
    <a className={className} href={to} target='_blank' rel='noopener noreferrer'>
      {children}
    </a>
  );
}
