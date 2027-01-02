import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { BackLink } from '../../../shared/components/BackLink';
import { EmptyText } from '../../../shared/components/EmptyText';
import { ErrorMessage } from '../../../shared/components/ErrorMessage';
import { ListError } from '../../../shared/components/ListError';
import { LoadingPlaceholder } from '../../../shared/components/LoadingPlaceholder';
import { PageHeading } from '../../../shared/components/PageHeading';
import { failureKey } from '../../../shared/services/request';
import { useWideScreen } from '../../../shared/services/wideScreen';
import { PlaceActions } from '../components/PlaceActions';
import { PlaceCard } from '../components/PlaceCard';
import { PlacesList } from '../components/PlacesList';
import { PlaceSteps } from '../components/PlaceSteps';
import { reportPathOf } from '../paths';
import { useOpenPlace } from '../services/openPlace';
import { useFlaggedPlaces, whyNotParsed } from '../services/parsedMaterial';
import { useChecksOf } from '../services/checksOfThePlaces';
import styles from './FlaggedPlacesPage.module.css';

function Places({ id }: { id: string }) {
  const { t } = useTranslation(['library', 'common']);
  const isWide = useWideScreen();
  const { data, isError, error, refetch } = useFlaggedPlaces(id);
  const places = data?.places;
  const openPlace = useOpenPlace(places);
  const { confirm, exclude } = useChecksOf(id, data, openPlace);
  const { open, go, heading } = openPlace;
  const why = data === undefined ? whyNotParsed(error) : null;
  if (why !== null) {
    return (
      <>
        <BackLink to={reportPathOf(id)} />
        <ErrorMessage title={t(`report.${why}.title`)} text={t(`report.${why}.text`)} />
      </>
    );
  }
  return (
    <>
      <div className={styles.top}>
        <BackLink to={reportPathOf(id)} />
        <div className={styles.heading}>
          <PageHeading>{t('places.title')}</PageHeading>
        </div>
        {places === undefined || open === undefined ? null : (
          <PlaceSteps places={places} open={open} onOpen={go} />
        )}
      </div>
      {data === undefined && isError ? (
        <ListError reason={t(`common:${failureKey(error)}`)} onTryAgain={() => void refetch()} />
      ) : null}
      {data === undefined && !isError ? <LoadingPlaceholder /> : null}
      {places?.length === 0 ? <EmptyText>{t('places.none')}</EmptyText> : null}
      {places === undefined || open === undefined ? null : (
        <div className={styles.columns}>
          {isWide ? <PlacesList places={places} open={open} onOpen={go} /> : null}
          {/* Another place begins anew: nothing that was asked or opened at the one before stays. */}
          <div key={open.id} className={styles.place}>
            <PlaceCard place={open} headingRef={heading} />
            <PlaceActions
              place={open}
              onConfirm={(press) => confirm(open, press)}
              onExclude={(press) => exclude(open, press)}
            />
          </div>
        </div>
      )}
    </>
  );
}

export default function FlaggedPlacesPage() {
  // The route gives the page no address without it. Another material begins the page anew.
  const id = useParams().materialId!;
  return <Places key={id} id={id} />;
}
