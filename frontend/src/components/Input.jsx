import { useId } from 'react';
import styles from './Input.module.css';

export default function Input({
  type = 'text',
  placeholder = '',
  value,
  onChange,
  onFocus,
  onBlur,
  disabled = false,
  error = false,
  helperText = '',
  label = '',
  size = 'md',
  className = '',
  ...props
}) {
  const id = useId();

  return (
    <div className={`${styles.container} ${className}`}>
      {label && <label htmlFor={id} className={styles.label}>{label}</label>}
      <input
        id={id}
        aria-invalid={error || undefined}
        aria-describedby={helperText ? `${id}-ajuda` : undefined}
        type={type}
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        onFocus={onFocus}
        onBlur={onBlur}
        disabled={disabled}
        className={`${styles.input} ${styles[size]} ${error ? styles.error : ''}`}
        {...props}
      />
      {helperText && <span id={`${id}-ajuda`} role={error ? 'alert' : undefined} className={`${styles.helper} ${error ? styles.errorText : ''}`}>{helperText}</span>}
    </div>
  );
}
