import { LIBRARY_PATH } from '../../shared/services/libraryPaths';

const ofTheMaterial = (id: string, page: string) =>
  `${LIBRARY_PATH}/materials/${encodeURIComponent(id)}/${page}`;

export const reportPathOf = (id: string) => ofTheMaterial(id, 'report');
// Without a place in the address it opens the first place not checked yet.
export const flaggedPathOf = (id: string) => ofTheMaterial(id, 'flagged');
