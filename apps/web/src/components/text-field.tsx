'use client';

import * as React from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

type TextFieldProps = React.InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  error?: string;
  hint?: string;
};

export const TextField = React.forwardRef<HTMLInputElement, TextFieldProps>(
  ({ label, error, hint, id, ...props }, ref) => {
    const autoId = React.useId();
    const inputId = id ?? autoId;
    const describedBy = [error && `${inputId}-error`, hint && `${inputId}-hint`]
      .filter(Boolean)
      .join(' ');
    return (
      <div className="space-y-1.5">
        <Label htmlFor={inputId}>{label}</Label>
        <Input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          {...props}
        />
        {hint && !error && (
          <p id={`${inputId}-hint`} className="text-[13px] text-muted-foreground">
            {hint}
          </p>
        )}
        {error && (
          <p id={`${inputId}-error`} className="text-[13px] text-danger">
            {error}
          </p>
        )}
      </div>
    );
  },
);
TextField.displayName = 'TextField';

export const PasswordField = React.forwardRef<HTMLInputElement, Omit<TextFieldProps, 'type'>>(
  (props, ref) => {
    const [visible, setVisible] = React.useState(false);
    return (
      <div className="relative">
        <TextField ref={ref} type={visible ? 'text' : 'password'} {...props} />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          className="absolute right-1 top-[1.7rem] grid size-8 place-items-center rounded-button text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          {visible ? (
            <EyeOff className="size-4" aria-hidden />
          ) : (
            <Eye className="size-4" aria-hidden />
          )}
        </button>
      </div>
    );
  },
);
PasswordField.displayName = 'PasswordField';

type TextareaFieldProps = React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string;
  error?: string;
  hint?: string;
};

/** A labelled multi-line field, wired the same way as TextField. */
export const TextareaField = React.forwardRef<HTMLTextAreaElement, TextareaFieldProps>(
  ({ label, error, hint, id, ...props }, ref) => {
    const autoId = React.useId();
    const fieldId = id ?? autoId;
    const describedBy = [error && `${fieldId}-error`, hint && `${fieldId}-hint`]
      .filter(Boolean)
      .join(' ');
    return (
      <div className="space-y-1.5">
        <Label htmlFor={fieldId}>{label}</Label>
        <Textarea
          ref={ref}
          id={fieldId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          {...props}
        />
        {hint && !error && (
          <p id={`${fieldId}-hint`} className="text-[13px] text-muted-foreground">
            {hint}
          </p>
        )}
        {error && (
          <p id={`${fieldId}-error`} className="text-[13px] text-danger">
            {error}
          </p>
        )}
      </div>
    );
  },
);
TextareaField.displayName = 'TextareaField';
