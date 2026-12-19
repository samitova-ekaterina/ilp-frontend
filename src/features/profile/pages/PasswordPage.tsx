import { useWideScreen } from '../../../shared/services/wideScreen';
import { PasswordForm } from '../components/PasswordForm';
import ProfilePage from './ProfilePage';

// A phone gets a screen of its own; a computer the profile with the form open in its row, as on the frame ProfileDesktop.
export default function PasswordPage() {
  return useWideScreen() ? <ProfilePage /> : <PasswordForm />;
}
