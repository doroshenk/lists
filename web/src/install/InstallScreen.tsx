import { useNavigate } from 'react-router';
import { HomeScreenStep } from '../first-run/HomeScreenStep';

/** How to put the app on the home screen, for someone who skipped that at first. */
export function InstallScreen() {
  const navigate = useNavigate();
  return (
    <HomeScreenStep
      onDone={() => {
        void navigate('/', { replace: true });
      }}
    />
  );
}
