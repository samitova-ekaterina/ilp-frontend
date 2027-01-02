import { ArrowDownUp } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../shared/components/Button';
import { ButtonLink } from '../../../shared/components/ButtonLink';
import { EmptyText } from '../../../shared/components/EmptyText';
import { IconButton } from '../../../shared/components/IconButton';
import { ListError } from '../../../shared/components/ListError';
import { LoadingPlaceholder } from '../../../shared/components/LoadingPlaceholder';
import { MainActions } from '../../../shared/components/MainActions';
import { PageHeading } from '../../../shared/components/PageHeading';
import { UPLOAD_PATH } from '../../../shared/services/libraryPaths';
import { failureKey } from '../../../shared/services/request';
import { MaterialList } from '../components/MaterialList';
import { useMaterialLevelCounts } from '../services/materialLevelCounts';
import { useMaterials } from '../services/materials';
import { useParsingWatch } from '../services/parsingWatch';
import styles from './AuthorLibraryPage.module.css';

function Materials({ list }: { list: ReturnType<typeof useMaterials> }) {
  const { t } = useTranslation(['library', 'common']);
  const counts = useMaterialLevelCounts();
  // Kept while the page is open: a heading may go and come back with the width or with a new reading.
  const [folded, setFolded] = useState<readonly string[]>([]);
  if (list.data === undefined) {
    return list.isError ? (
      <ListError
        reason={t(`common:${failureKey(list.error)}`)}
        onTryAgain={() => void list.refetch()}
      />
    ) : (
      <LoadingPlaceholder />
    );
  }
  if (list.data.length === 0) {
    return <EmptyText>{t('list.empty')}</EmptyText>;
  }
  const isLoading = list.isMoreOnItsWay;
  // Numbers that could not be read anew are no numbers of these rows.
  const numbers = counts.isError ? undefined : counts.data;
  return (
    <>
      <MaterialList materials={list.data} counts={numbers} folded={folded} onFold={setFolded} />
      {list.hasNextPage || isLoading ? (
        <div className={styles.more}>
          <Button variant="secondary" busy={isLoading} onClick={list.showMore}>
            {isLoading ? t('common:loading') : t('list.showMore')}
          </Button>
        </div>
      ) : null}
    </>
  );
}

const NOTHING_TO_WATCH: [] = [];

// The list is read here, so that the heading is drawn with it: it takes the focus of what goes from the page with a new list.
export default function AuthorLibraryPage() {
  const { t } = useTranslation(['library', 'common']);
  const list = useMaterials();
  useParsingWatch(list.data ?? NOTHING_TO_WATCH, list.readAgain);
  const sort = (
    <IconButton bare label={t('list.sort')} icon={ArrowDownUp} onClick={list.turnTheOrder} />
  );
  return (
    <>
      <PageHeading aside={list.data?.length ? sort : null}>{t('common:menu.library')}</PageHeading>
      <Materials list={list} />
      <MainActions>
        <ButtonLink main to={UPLOAD_PATH}>
          {t('common:uploadMaterial')}
        </ButtonLink>
      </MainActions>
    </>
  );
}
