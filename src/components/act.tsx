import type { ComponentProps } from 'react';
import { run } from '../actions.ts';
import type { Action } from '../actions.ts';

// A button that does one of the named actions.
export const Act = ({ on, value, ...props }: { on: Action; value?: string } & Omit<ComponentProps<'button'>, 'value' | 'onClick'>) => (
  <button type='button' data-action={on} data-value={value} onClick={() => void run(on, value)} {...props} />
);
