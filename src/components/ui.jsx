import { Slot } from '@radix-ui/react-slot';
import { cva } from 'class-variance-authority';
import { clsx } from 'clsx';

const buttonVariants = cva('btn', {
  variants: {
    variant: { default: 'primary', outline: 'secondary', ghost: 'plain' },
    size: { default: '', sm: 'small' },
  },
  defaultVariants: { variant: 'default', size: 'default' },
});

export function Button({ asChild = false, variant, size, className, ...props }) {
  const Component = asChild ? Slot : 'button';
  return <Component data-slot="button" className={clsx(buttonVariants({ variant, size }), className)} {...props} />;
}

export function Input({ className, ...props }) {
  return <input data-slot="input" className={clsx('ui-input', className)} {...props} />;
}

export function Card({ className, ...props }) {
  return <section data-slot="card" className={clsx('panel glass-card', className)} {...props} />;
}

export function CardHeader({ className, ...props }) {
  return <header data-slot="card-header" className={clsx('glass-card-head', className)} {...props} />;
}

export function CardContent({ className, ...props }) {
  return <div data-slot="card-content" className={clsx('glass-card-content', className)} {...props} />;
}
