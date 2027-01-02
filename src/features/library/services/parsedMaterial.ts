import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  FlaggedPlacesResponse,
  MaterialExerciseResponse,
  MaterialResponse,
  ParsingReportResponse,
} from '../../../shared/models/api';
import { ApiError, isApiError, request } from '../../../shared/services/request';
import { areExercises, areFlaggedPlaces, isAMaterial, isAParsingReport } from './materialAnswers';
import {
  type AsOf,
  isBeforeAnOwnChange,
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

type Reading<T> = { answer: T } & AsOf;

// Since which change each failed reading has been asked for.
const failures = new WeakMap<Error, AsOf>();

const keyOfAParsedMaterial = (id: string, what: string) => [...MATERIALS_KEY, what, id];

// Read anew with every change of the materials. What the user has changed here and the page could not read anew is not
// shown as it was: an action would be done over what is no longer so.
function useReadAnew<T>(queryKey: string[], read: () => Promise<T>) {
  const client = useQueryClient();
  const { data, isError, isFetching, error, refetch } = useQuery({
    queryKey,
    queryFn: async (): Promise<Reading<T>> => {
      const asOf = theLastChange();
      try {
        return { answer: await read(), asOf };
      } catch (error) {
        failures.set(error as Error, { asOf });
        throw error;
      }
    },
    meta: { failureShownByThePage: isBeforeAnOwnChange },
    // One reading at a return and not two: the hook below asks for it, also after one that was on its way.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  useNoOlderReading(queryKey);
  useEachReturn(() => void readTheMaterialsAgain(client));
  // A failure from before the change says nothing of the reading that is on its way after it.
  const isOfNow = isError && !isBeforeAnOwnChange(failures.get(error));
  const shown = isOfNow && isBeforeAnOwnChange(data) ? undefined : data?.answer;
  return {
    data: shown,
    // Asked for again, it has not failed yet: the page waits for it as for the first one.
    isError: isError && !isFetching,
    error,
    refetch,
  };
}

export const useParsingReport = (id: string) =>
  useReadAnew(keyOfAParsedMaterial(id, 'parsing-report'), () =>
    readOfAParsedMaterial<ParsingReportResponse>(id, 'parsing-report', isAParsingReport),
  );

const FLAGGED_PLACES = 'flagged-places';

export const useFlaggedPlaces = (id: string) =>
  useReadAnew(keyOfAParsedMaterial(id, FLAGGED_PLACES), () =>
    readOfAParsedMaterial<FlaggedPlacesResponse>(id, FLAGGED_PLACES, areFlaggedPlaces),
  );

// Nothing until the places are read after what the user has changed here.
export function placesReadSinceTheChange(client: QueryClient, id: string) {
  const reading = client.getQueryData<Reading<FlaggedPlacesResponse>>(
    keyOfAParsedMaterial(id, FLAGGED_PLACES),
  );
  return isBeforeAnOwnChange(reading) ? undefined : reading?.answer;
}

// What was read last, also when the page is not drawn with it yet.
export const placesReadLast = (client: QueryClient, id: string) =>
  client.getQueryData<Reading<FlaggedPlacesResponse>>(keyOfAParsedMaterial(id, FLAGGED_PLACES))
    ?.answer;

export const useMaterialExercises = (id: string) =>
  useReadAnew(keyOfAParsedMaterial(id, 'exercises'), () =>
    readOfAParsedMaterial<MaterialExerciseResponse[]>(id, 'exercises', areExercises),
  );
