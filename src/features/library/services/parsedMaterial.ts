import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  MaterialExerciseResponse,
  MaterialResponse,
  ParsingReportResponse,
} from '../../../shared/models/api';
import { ApiError, isApiError, request } from '../../../shared/services/request';
import { areExercises, isAMaterial, isAParsingReport } from './materialAnswers';
import {
  MATERIALS_KEY,
  readTheMaterialsAgain,
  theLastChange,
  useEachReturn,
  useNoOlderReading,
} from './materialReadings';

const NOT_PARSED = 'material.not-parsed';

// The server answers the same while a material is parsed and when its parsing has failed: what to do then differs.
class ParsingFailed extends ApiError {
  constructor(refused: ApiError) {
    super(refused.status, refused.problem, refused);
  }
}

const isNotParsed = (error: unknown): error is ApiError =>
  isApiError(error) && error.problem?.code === NOT_PARSED;

// Why there is nothing to show of a material opened by an old address, or nothing when it is for another reason.
export function whyNotParsed(error: unknown): 'stillParsed' | 'parsingFailed' | null {
  if (!isNotParsed(error)) {
    return null;
  }
  return error instanceof ParsingFailed ? 'parsingFailed' : 'stillParsed';
}

async function readOfAParsedMaterial<T>(
  id: string,
  what: string,
  isExpected: (status: number, body: unknown) => boolean,
): Promise<T> {
  const address = `/api/v1/materials/${encodeURIComponent(id)}`;
  const read = () => request<T>(`${address}/${what}`, undefined, { isExpected });
  try {
    return await read();
  } catch (error) {
    if (!isNotParsed(error)) {
      throw error;
    }
    const { status } = await request<MaterialResponse>(address, undefined, {
      isExpected: isAMaterial,
    });
    // The parsing has ended between the two questions.
    if (status === 'parsed') {
      return read();
    }
    throw status === 'processing' ? error : new ParsingFailed(error);
  }
}

// What the server tells only of a parsed material: read anew with every change of the materials.
function useOfAParsedMaterial<T>(
  id: string,
  what: string,
  isExpected: (status: number, body: unknown) => boolean,
) {
  const client = useQueryClient();
  const queryKey = [...MATERIALS_KEY, what, id];
  const reading = useQuery({
    queryKey,
    queryFn: async () => {
      const asOf = theLastChange();
      return { answer: await readOfAParsedMaterial<T>(id, what, isExpected), asOf };
    },
    select: ({ answer }) => answer,
    meta: { failureShownByThePage: 'untilRead' },
    // One reading at a return and not two: the hook below asks for it, also after one that was on its way.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  useNoOlderReading(queryKey);
  useEachReturn(() => void readTheMaterialsAgain(client));
  return reading;
}

export const useParsingReport = (id: string) =>
  useOfAParsedMaterial<ParsingReportResponse>(id, 'parsing-report', isAParsingReport);

export const useMaterialExercises = (id: string) =>
  useOfAParsedMaterial<MaterialExerciseResponse[]>(id, 'exercises', areExercises);
