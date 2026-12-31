import type { TFunction } from 'i18next';
import type { UploadLimitsResponse } from '../../../shared/models/api';
import { fieldErrorText } from '../../../shared/services/formRefusals';
import { type Refusal, refusalText } from '../../../shared/services/refusals';
import { fileFault } from './fileCheck';
import { valuesOfTheLimits } from './uploadLimits';

// Why a file does not go: a reason with a name of its own, or an error the server gives to the field of the file.
type RefusalOfAFile = { reason: string } | { field: string };

// A file with all that has been said of it: each choice makes a new record, so nothing said before stays beside the next file.
export type ChosenFile = {
  file: File;
  // Counts the choices: the question is of the file with its number, and the same refusal of the next file is said again.
  number: number;
  // What the server has said of the file, or what was found when it was about to go.
  refused: RefusalOfAFile | null;
};

export function anotherFile(before: ChosenFile | null, file: File): ChosenFile {
  return { file, number: (before?.number ?? 0) + 1, refused: null };
}

export function refusedFile(chosen: ChosenFile, refused: RefusalOfAFile): ChosenFile {
  return { ...chosen, refused };
}

// The refusals of the server about the file itself are named so. One that ends by itself is of the server, not of the file.
export function reasonAboutTheFile(refusal: Refusal | null): RefusalOfAFile | null {
  return refusal !== null &&
    refusal.waitSeconds === null &&
    refusal.code?.startsWith('material.') === true
    ? { reason: refusal.code }
    : null;
}

// Looked at in each drawing: the limits may come after the choice. A file on its way is left to the server.
export function refusalOfTheFile(
  chosen: ChosenFile | null,
  limits: UploadLimitsResponse | undefined,
  onItsWay: boolean,
): RefusalOfAFile | null {
  if (chosen === null || onItsWay) {
    return null;
  }
  const fault = fileFault(chosen.file, limits);
  return fault === null ? chosen.refused : { reason: fault };
}

export function textOfTheRefusal(
  refused: RefusalOfAFile,
  tOfTheForm: TFunction,
  t: TFunction,
  limits: UploadLimitsResponse | undefined,
): string {
  return 'reason' in refused
    ? refusalText({ code: refused.reason, waitSeconds: null }, t, valuesOfTheLimits(limits))
    : fieldErrorText(tOfTheForm, 'file', refused.field);
}
