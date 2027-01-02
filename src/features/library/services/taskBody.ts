// The body of a task has the form of the type of its exercise. This page knows the parts with their answers and the word
// bank; what it does not know is not shown, and the text of the task always is.
export type AnswerPart = {
  id: string;
  key: string[];
  position: number | null;
};

const fieldsOf = (value: unknown) => (value ?? {}) as Record<string, unknown>;
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const isAText = (value: unknown): value is string => typeof value === 'string';

export function partsOf(body: unknown): AnswerPart[] {
  return listOf(fieldsOf(body).parts).flatMap((part) => {
    const { id, key, position } = fieldsOf(part);
    return isAText(id)
      ? [
          {
            id,
            key: listOf(key).filter(isAText),
            position: typeof position === 'number' ? position : null,
          },
        ]
      : [];
  });
}

export function wordsOfTheBank(sharedBody: unknown): string[] {
  return listOf(fieldsOf(sharedBody).bank)
    .map((word) => (isAText(word) ? word : fieldsOf(word).text))
    .filter(isAText);
}
