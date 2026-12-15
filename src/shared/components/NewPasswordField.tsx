import { useTranslation } from 'react-i18next';
import { type PasswordRuleState, passwordRuleState } from '../services/passwordRule';
import type { FieldNote } from './FieldFrame';
import { PasswordField, type PasswordFieldProps } from './PasswordField';

const RULE_LINE: Record<PasswordRuleState, { kind: FieldNote['kind']; key: string } | undefined> = {
  empty: undefined,
  short: { kind: 'error', key: 'password.rule.min' },
  long: { kind: 'error', key: 'password.rule.max' },
  fits: { kind: 'correct', key: 'password.rule.min' },
};

// The form holds the value, so the line follows also a reset and a value the code puts in: with React Hook Form, through Controller.
type NewPasswordFieldProps = Omit<PasswordFieldProps, 'note' | 'value'> & { value: string };

export function NewPasswordField({ value, ...props }: NewPasswordFieldProps) {
  const { t } = useTranslation();
  const line = RULE_LINE[passwordRuleState(value)];
  return (
    <PasswordField
      autoComplete="new-password"
      {...props}
      value={value}
      note={line && { kind: line.kind, text: t(line.key) }}
    />
  );
}
