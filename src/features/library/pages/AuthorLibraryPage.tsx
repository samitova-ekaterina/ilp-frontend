import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../shared/components/Button';
import { ButtonLink } from '../../../shared/components/ButtonLink';
import { EmptyText } from '../../../shared/components/EmptyText';
import { ListError } from '../../../shared/components/ListError';
import { LoadingPlaceholder } from '../../../shared/components/LoadingPlaceholder';
import { MainActions } from '../../../shared/components/MainActions';
import { PageHeading } from '../../../shared/components/PageHeading';
import { UPLOAD_PATH } from '../../../shared/services/libraryPaths';
import { failureKey } from '../../../shared/services/request';
import { MaterialList } from '../components/MaterialList';
import { useMaterialLevelCounts } from '../services/materialLevelCounts';
import { useMaterials } from '../services/materials';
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
  return (
    <>
      <MaterialList materials={list.data} counts={counts.data} folded={folded} onFold={setFolded} />
      {list.hasNextPage ? (
        <div className={styles.more}>
          <Button variant="secondary" busy={list.isFetchingNextPage} onClick={list.showMore}>
            {list.isFetchingNextPage ? t('common:loading') : t('list.showMore')}
          </Button>
        </div>
      ) : null}
    </>
  );
}

// The list is read here, so that the heading is drawn with it: it takes the focus of what goes from the page with a new list.
export default function AuthorLibraryPage() {
  const { t } = useTranslation();
  const list = useMaterials('asc');
  return (
    <>
      <PageHeading>{t('menu.library')}</PageHeading>
      <Materials list={list} />
      <MainActions>
        <ButtonLink main to={UPLOAD_PATH}>
          {t('uploadMaterial')}
        </ButtonLink>
      </MainActions>
    </>
  );
}
