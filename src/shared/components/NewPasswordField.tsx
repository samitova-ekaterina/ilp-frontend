import { useState } from 'react';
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

export function NewPasswordField({ onChange, ...props }: Omit<PasswordFieldProps, 'note'>) {
  const { t } = useTranslation();
  const [state, setState] = useState<PasswordRuleState>('empty');
  const line = RULE_LINE[state];
  return (
    <PasswordField
      autoComplete="new-password"
      {...props}
      note={line && { kind: line.kind, text: t(line.key) }}
      onChange={(event) => {
        setState(passwordRuleState(event.target.value));
        onChange?.(event);
      }}
    />
  );
}
