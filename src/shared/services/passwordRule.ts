const PASSWORD_MIN_LENGTH = 15;
const PASSWORD_MAX_LENGTH = 128;

export type PasswordRuleState = 'empty' | 'short' | 'long' | 'fits';

// Characters are counted as the server counts them: a sign written with two UTF-16 units is one character.
export function passwordRuleState(password: string): PasswordRuleState {
  const length = [...password].length;
  if (length === 0) {
    return 'empty';
  }
  if (length < PASSWORD_MIN_LENGTH) {
    return 'short';
  }
  if (length > PASSWORD_MAX_LENGTH) {
    return 'long';
  }
  return 'fits';
}
