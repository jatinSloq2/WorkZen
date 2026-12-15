'use client';

import * as React from 'react';
import * as SelectPrimitive from '@radix-ui/react-select';
import { Check, ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '@/lib/utils';
import { inputClasses } from './input';

/**
 * shadcn/ui Select, on Radix. Replaces the native <select> so the open list matches the
 * rest of the interface (strong outline, hard shadow) and works the same in every browser.
 */
export const Select = SelectPrimitive.Root;
export const SelectGroup = SelectPrimitive.Group;
export const SelectValue = SelectPrimitive.Value;

export function SelectTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Trigger>) {
  return (
    <SelectPrimitive.Trigger
      className={cn(
        inputClasses,
        'flex items-center justify-between gap-2 whitespace-nowrap text-left',
        'data-[placeholder]:text-subtle data-[state=open]:border-ring [&>span]:line-clamp-1 [&>span]:min-w-0',
        className,
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon asChild>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-subtle" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  );
}

function ScrollButton({
  className,
  up,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollUpButton> & { up?: boolean }) {
  const Primitive = up ? SelectPrimitive.ScrollUpButton : SelectPrimitive.ScrollDownButton;
  const Icon = up ? ChevronUp : ChevronDown;
  return (
    <Primitive
      className={cn('flex h-6 cursor-default items-center justify-center text-subtle', className)}
      {...props}
    >
      <Icon className="size-4" aria-hidden />
    </Primitive>
  );
}

export function SelectContent({
  className,
  children,
  position = 'popper',
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Content>) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        position={position}
        sideOffset={6}
        collisionPadding={12}
        className={cn(
          'relative z-[60] max-h-[min(20rem,var(--radix-select-content-available-height))] min-w-[8rem] overflow-hidden',
          'rounded-card border-2 border-border-strong bg-elevated text-sm text-foreground shadow-neo-sm',
          'data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out',
          position === 'popper' &&
            'w-[var(--radix-select-trigger-width)] min-w-[var(--radix-select-trigger-width)]',
          className,
        )}
        {...props}
      >
        <ScrollButton up />
        <SelectPrimitive.Viewport className="p-1">{children}</SelectPrimitive.Viewport>
        <ScrollButton />
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  );
}

export function SelectLabel({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Label>) {
  return (
    <SelectPrimitive.Label
      className={cn('px-2.5 py-1.5 text-[11px] font-semibold text-subtle', className)}
      {...props}
    />
  );
}

export function SelectItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Item>) {
  return (
    <SelectPrimitive.Item
      className={cn(
        'relative flex min-h-9 w-full select-none items-center rounded-button py-1.5 pl-2.5 pr-8 text-[13px] outline-none',
        'data-[highlighted]:bg-hover data-[highlighted]:text-foreground data-[state=checked]:font-semibold',
        'data-[disabled]:pointer-events-none data-[disabled]:opacity-50 max-md:min-h-11',
        className,
      )}
      {...props}
    >
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator className="absolute right-2.5 grid place-items-center">
        <Check className="size-4 text-primary" aria-hidden />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  );
}

export function SelectSeparator({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Separator>) {
  return (
    <SelectPrimitive.Separator className={cn('-mx-1 my-1 h-px bg-divider', className)} {...props} />
  );
}

// ---------- The one-line version most screens use ----------

export type SelectOption = { value: string; label: React.ReactNode; disabled?: boolean };

// Radix does not allow an item whose value is an empty string, and forms use "" for "none".
const EMPTY = '__empty__';
const toRadix = (v: string) => (v === '' ? EMPTY : v);
const fromRadix = (v: string) => (v === EMPTY ? '' : v);

/**
 * A complete select from a list of options. An option with value "" is allowed and means "none",
 * so forms and filters can keep using "" for "no choice".
 */
export function SelectField({
  value,
  onValueChange,
  options,
  placeholder,
  id,
  name,
  disabled,
  invalid,
  className,
  triggerClassName,
  'aria-label': ariaLabel,
  'aria-describedby': describedBy,
}: {
  value: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  id?: string;
  name?: string;
  disabled?: boolean;
  invalid?: boolean;
  /** Classes for the wrapper, e.g. a width. */
  className?: string;
  triggerClassName?: string;
  'aria-label'?: string;
  'aria-describedby'?: string;
}) {
  return (
    <div className={cn('min-w-0', className)}>
      <Select
        value={toRadix(value)}
        onValueChange={(v) => onValueChange(fromRadix(v))}
        disabled={disabled}
        name={name}
      >
        <SelectTrigger
          id={id}
          aria-label={ariaLabel}
          aria-describedby={describedBy}
          aria-invalid={invalid ? true : undefined}
          className={triggerClassName}
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={toRadix(o.value)} disabled={o.disabled}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
