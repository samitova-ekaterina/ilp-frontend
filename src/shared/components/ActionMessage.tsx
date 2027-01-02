import { useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useAnyOnItsWay } from '../services/actions';
import { type ActionMessage as Offered, useToasts } from '../services/toasts';
import styles from './ActionMessage.module.css';
import { CloseMessage } from './CloseMessage';
import list from './ToastList.module.css';

function Message({ says, offers }: Offered) {
  const { t } = useTranslation();
  const offer = useToasts((state) => state.offer);
  const isWaiting = useAnyOnItsWay(offers.waitsFor);
  const own = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const words = useId();
  // It may appear above what is seen of a page scrolled down. The focus also has a screen reader read the message.
  useEffect(() => {
    own.current!.scrollIntoView({ block: 'nearest' });
    button.current!.focus({ preventScroll: true });
  }, []);
  return (
    <div ref={own} className={`${list.toast} ${styles.message}`}>
      <div className={styles.content}>
        <p id={words} className={styles.text}>
          {t(says)}
        </p>
        <button
          ref={button}
          type="button"
          aria-describedby={words}
          aria-disabled={isWaiting || undefined}
          className={styles.action}
          // The key of the press before may still be held when the focus comes here.
          onKeyDown={(press) => (press.repeat ? press.preventDefault() : undefined)}
          onClick={isWaiting ? undefined : offers.onAct}
        >
          {t(offers.label)}
        </button>
      </div>
      <CloseMessage label={t('toasts.close')} onClose={() => offer(null)} />
    </div>
  );
}

// The place of the message with an action: in the page, over the heading, so that it covers nothing.
export function ActionMessage() {
  const offered = useToasts((state) => state.offered);
  // Another message is drawn anew, also with the same words: it takes the focus as the first one did.
  return offered === null ? null : <Message key={offered.id} {...offered} />;
}
